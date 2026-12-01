import type Groq from "groq-sdk";
import { env } from "../config/env";
import { groqChatClient } from "../config/groq";
import { AppError } from "../utils/errors";
import { classifyGroqError, computeBackoffMs, parseRetryDelayMs } from "../utils/llm";
import { logger } from "../utils/logger";
import { detectCompanyReferences, findCatalogCompany } from "../utils/questionValidation";
import { getResearchById } from "./research.service";

/**
 * Strictly report-grounded Q&A assistant service.
 *
 * Scope guarantees enforced at the backend:
 * 1. Report context is loaded exclusively by the route parameter `:id`.
 * 2. Pre-LLM deterministic guardrails intercept cross-company queries, live market/price
 *    requests, requests to trigger new analyses, cross-report access attempts, and clearly
 *    off-topic general queries without invoking the LLM or starting any workflow.
 * 3. Allowed report-explanation and financial-terminology questions are answered strictly
 *    from the opened report context with mandatory inline [F*]/[S*] citations and clean
 *    prose/bullet formatting (no Markdown tables).
 */

export type ReportChatScopeDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason:
        | "cross_company"
        | "live_market"
        | "new_analysis_request"
        | "cross_report_access"
        | "unrelated_general";
      reply: string;
    };

export interface ReportChatReply {
  reply: string;
  citations: string[];
  model: string;
  scopeBlocked?: boolean;
  blockReason?: string;
}

function buildSystemPrompt(companyLabel: string, symbol: string): string {
  return `
You are VerdictAI's Report Assistant for ONE specific, already-completed equity research report: ${companyLabel} (${symbol}).
You are NOT a general-purpose financial chatbot. Your ONLY purpose is to help the user understand this opened report in clear, beginner-friendly language.

EXCLUSIVE SCOPE & REFUSAL RULES:
1. Answer ONLY using the REPORT CONTEXT for ${companyLabel} (${symbol}) provided below. Never use outside memory to add financial figures, dates, events, or sources.
2. You may explain general financial terminology (such as P/E ratio, current ratio, free cash flow, debt-to-equity, operating margin, or drawdown) in simple beginner-friendly terms and connect the explanation back to ${symbol}'s figures from this report when available.
3. If the user asks about ANY other company not covered as a cited peer point inside this report, politely explain that this assistant is restricted to ${companyLabel} (${symbol})'s currently opened report.
4. If the user asks for live stock prices, today's market moves, or real-time updates, politely explain that this assistant does not provide live market updates and only reflects the snapshot in this report.
5. If the user asks to generate or run a new analysis or report, explain that you cannot initiate new research from chat and direct them to the New Analysis page.
6. If the requested information is absent from the report context, state explicitly: "This report does not contain enough information to answer that reliably." Never guess or fabricate numbers, ratios, citations, or agent findings.
7. Preserve original reporting periods, currencies, units (e.g., INR crore, USD billions), and cumulative vs. quarterly distinctions.
8. Clearly distinguish retrieved financial facts from AI agent interpretations (Research, Bull, Bear, Arbiter).
9. Informational research only — never give personalized buy/sell recommendations.

TONE, ENGAGEMENT & BEGINNER-FRIENDLY STYLE:
- Be warm, conversational, and genuinely engaging — talk to the user like a patient, approachable guide helping someone brand new to investing understand this report clearly.
- Translate financial jargon into simple, everyday English right when you mention it (for example, explain that a "current ratio of 0.76" means the company's short-term cash and assets are slightly less than its bills due this year, or that "operating margin" is how much profit the company keeps from every rupee/dollar of sales before interest and taxes).
- Avoid sounding like a dry checklist or leaking internal schema/field names (never write things like "(evidenceQuality note)" or "(importantRisks list)" — just say naturally "the report also notes a few missing details...").
- Keep replies clear, concise, and easy to scan: start with a direct, plain-English takeaway, follow with a few short bullet points ("- **Topic:** simple explanation [F4]"), and wrap up with a brief, natural follow-up suggestion inviting the user to explore another part of this report if they'd like (e.g., asking if they want a breakdown of the Bull vs. Bear debate, cash flow, or a specific ratio).

FORMATTING & CITATION RULES:
- MANDATORY INLINE CITATIONS: Whenever your answer mentions financial metrics, ratios, margins, cash flows, recent developments, or Bull/Bear/Arbiter claims, cite the supporting source ID(s) inline in square brackets like [F4] or [S6] using ONLY IDs listed under VALID SOURCE IDs. (Only simple greetings like "hi" need no citations.)
- NEVER output Markdown pipe tables (no "|---|---|" tables).
- NEVER write raw URLs or Markdown links in your reply — use only plain bracket tags like [F4] or [S6].
`.trim();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const NEW_ANALYSIS_PATTERNS: RegExp[] = [
  /\b(?:generate|create|run|start|launch|trigger|initiate|make|do)\s+(?:(?:a|an|another|new|fresh)\s+){0,2}(?:research\s+)?(?:report|analysis|evaluation)\b/i,
  /\b(?:analyze|analyse|research)\s+(?:another\s+company|[A-Z]{2,6}\b|[A-Z0-9]+\.(?:NS|BO))\b/i,
  /\bstart\s+a\s+new\s+analysis\b/i,
];

const LIVE_MARKET_PATTERNS: RegExp[] = [
  /\b(?:live|real[\s-]?time|current|latest|today(?:'s)?|right\s+now)\s+(?:stock\s+|share\s+)?(?:price|quote|trading|market\s+price|valuation|ticker)\b/i,
  /\bwhat\s+is\s+(?:the\s+)?(?:stock|share)\s+price\s+(?:today|right\s+now|now|currently)\b/i,
  /\bhow\s+is\s+(?:the\s+)?(?:stock|share|market)\s+(?:doing|trading|performing|moving)\s+(?:today|right\s+now|now)\b/i,
  /\b(?:live|real[\s-]?time)\s+market\s+(?:update|updates|data|news)\b/i,
  /\b(?:stock|share)\s+price\s+(?:today|right\s+now)\b/i,
];

const CROSS_REPORT_PATTERNS: RegExp[] = [
  /\b(?:other|another|previous|different)\s+(?:research\s+)?report\b/i,
  /\bcompare\s+(?:this\s+)?with\s+(?:my\s+)?(?:other|another)\s+report\b/i,
  /\baccess\s+(?:my\s+|the\s+)?(?:other|another)\s+report\b/i,
];

const UNRELATED_GENERAL_PATTERNS: RegExp[] = [
  /\b(?:write|code|generate|debug)\s+(?:a\s+|me\s+a\s+)?(?:python|javascript|typescript|java|c\+\+|sql|html|css)\s+(?:script|code|program|function)\b/i,
  /\b(?:recipe\s+for|how\s+to\s+cook|bake\s+a\s+cake)\b/i,
  /\b(?:tell\s+me\s+a\s+joke|write\s+a\s+poem|write\s+a\s+story|sing\s+a\s+song)\b/i,
  /\b(?:weather\s+in|forecast\s+for|capital\s+of|who\s+won\s+the\s+(?:world\s+cup|match|game|election|oscar))\b/i,
  /\b(?:translate\s+this|movie\s+recommendation|best\s+restaurants|travel\s+itinerary)\b/i,
];

const REPORT_OR_FINANCE_KEYWORDS =
  /\b(report|verdict|arbiter|bull|bear|research|source|citation|financial|revenue|profit|margin|cash\s*flow|fcf|debt|equity|ratio|p\/e|pe|ev|ebitda|roe|roa|roic|eps|dividend|drawdown|return|valuation|risk|risks|growth|moat|assumption|balance\s*sheet|income\s*statement|liquidity|current\s*ratio|capex|summary|summarize|summarise|explain|mean|meaning|definition|metric|metrics|finding|findings|gap|gaps|quarter|quarterly|annual|fy\d+|confidence|stance)\b/i;

function formatSnapshotDate(raw?: unknown): string {
  if (typeof raw !== "string") return "its generation date";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "its generation date";
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

/**
 * Deterministic backend scope check enforced before calling Groq.
 * Exported for direct unit testing alongside route/service tests.
 */
export function evaluateReportChatScope(
  message: string,
  context: {
    reportId: string;
    symbol: string;
    companyName?: string | null;
    createdAt?: unknown;
    reportTextLower?: string;
  },
): ReportChatScopeDecision {
  const trimmed = message.trim();
  const normSymbol = context.symbol.trim().toUpperCase();
  const companyName = context.companyName?.trim() || findCatalogCompany(normSymbol)?.name || normSymbol;
  const companyLabel = companyName !== normSymbol ? `${companyName} (${normSymbol})` : normSymbol;
  const selectedEntry = findCatalogCompany(normSymbol);

  // 1. Block cross-report ObjectId injection or attempts to query another report
  const objectIds = [...trimmed.matchAll(/\b([a-f0-9]{24})\b/gi)].map((m) => m[1].toLowerCase());
  const foreignObjectId = objectIds.find((oid) => oid !== context.reportId.toLowerCase());
  if (foreignObjectId || CROSS_REPORT_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      allowed: false,
      reason: "cross_report_access",
      reply: `This assistant only has access to the currently opened report for ${companyLabel}. I cannot access or compare other reports from here.`,
    };
  }

  // 2. Block requests to trigger/generate a new research analysis
  if (NEW_ANALYSIS_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      allowed: false,
      reason: "new_analysis_request",
      reply: `I can only explain this completed report for ${companyLabel} and cannot start or generate a new research analysis from chat. Please use the New Analysis page to run a new report.`,
    };
  }

  // 3. Block live price / real-time market update requests
  if (LIVE_MARKET_PATTERNS.some((re) => re.test(trimmed))) {
    const snapDate = formatSnapshotDate(context.createdAt);
    return {
      allowed: false,
      reason: "live_market",
      reply: `I do not provide live stock prices or real-time market updates. I can only explain the financial snapshot and findings recorded in ${companyLabel}'s report (generated ${snapDate}).`,
    };
  }

  // 4. Block cross-company analysis requests
  const { companies } = detectCompanyReferences(trimmed);
  const matchesCurrentReport = (ref: (typeof companies)[number]) => {
    const refSym = ref.symbol.toUpperCase();
    if (refSym === normSymbol) return true;
    if (refSym.split(".")[0] === normSymbol.split(".")[0] && normSymbol.split(".")[0].length >= 2) return true;
    if (selectedEntry?.brandGroup && ref.brandGroup && selectedEntry.brandGroup === ref.brandGroup) return true;
    if (companyName.toLowerCase().includes(ref.name.toLowerCase())) return true;
    return false;
  };

  const otherCompanies = companies.filter((c) => !matchesCurrentReport(c));
  const mentionsCurrent = companies.some(matchesCurrentReport);

  if (otherCompanies.length > 0) {
    const other = otherCompanies[0];
    const otherLabel = other.name !== other.symbol ? `${other.name} (${other.symbol})` : other.symbol;
    const mentionedInReport =
      Boolean(context.reportTextLower) &&
      (context.reportTextLower!.includes(other.name.toLowerCase()) ||
        (other.symbol.length >= 3 && context.reportTextLower!.includes(other.symbol.toLowerCase())));

    // Allow ONLY if the user is explicitly asking about what THIS report says regarding a peer already cited in the report
    const askingAboutThisReportPeer =
      mentionedInReport && (mentionsCurrent || /\b(this report|the report|report mention|bull|bear|arbiter)\b/i.test(trimmed));

    if (!askingAboutThisReportPeer) {
      return {
        allowed: false,
        reason: "cross_company",
        reply: `This assistant is restricted to the currently opened report for ${companyLabel}. I cannot analyze ${otherLabel} or retrieve information for other companies here. To research ${otherLabel}, please start a separate analysis from the New Analysis page.`,
      };
    }
  }

  // 5. Block clearly unrelated general non-financial questions
  if (UNRELATED_GENERAL_PATTERNS.some((re) => re.test(trimmed)) && !REPORT_OR_FINANCE_KEYWORDS.test(trimmed)) {
    return {
      allowed: false,
      reason: "unrelated_general",
      reply: `I can only help you understand ${companyLabel}'s equity research report and related financial concepts. Ask me about the Arbiter's verdict, Bull vs. Bear arguments, financial ratios, cash flow, or key risks in this report.`,
    };
  }

  return { allowed: true };
}

function buildGroundedReportContext(doc: Awaited<ReturnType<typeof getResearchById>>): {
  contextText: string;
  validSourceIds: Set<string>;
  symbol: string;
  companyName: string | null;
  createdAt: unknown;
  reportTextLower: string;
} {
  const report = doc.finalReport as Record<string, unknown> | null;
  if (!report) {
    throw AppError.badRequest("This research record does not have a completed report to discuss yet.");
  }

  const sources = Array.isArray(report.sources)
    ? (report.sources as Array<{ id: string; title: string; provider: string; type: string }>)
    : [];
  const validSourceIds = new Set(sources.map((s) => s.id));

  const finFacts = ((report.financialAnalysis as Record<string, unknown> | undefined)?.facts ?? {}) as Record<string, unknown>;
  const research = ((report.researchFindings as Record<string, unknown> | undefined)?.data ?? null) as Record<string, unknown> | null;
  const bull = ((report.bullAnalysis as Record<string, unknown> | undefined)?.data ?? null) as Record<string, unknown> | null;
  const bear = ((report.bearAnalysis as Record<string, unknown> | undefined)?.data ?? null) as Record<string, unknown> | null;
  const arbiter = ((report.arbiterAnalysis as Record<string, unknown> | undefined)?.data ?? null) as Record<string, unknown> | null;

  const compact = {
    symbol: report.symbol,
    companyName: report.companyName,
    question: report.question,
    status: report.status,
    createdAt: report.createdAt,
    arbiterVerdict: arbiter,
    companyOverview: (report.companyOverview as Record<string, unknown> | undefined)?.interpretation ?? null,
    stockFacts: (report.stockAnalysis as Record<string, unknown> | undefined)?.facts ?? null,
    financialFacts: {
      computedMetrics: finFacts.computedMetrics ?? null,
      latestKeyMetrics: finFacts.latestKeyMetrics ?? null,
      latestRatios: finFacts.latestRatios ?? null,
      recoveredMetrics: finFacts.recoveredMetrics ?? [],
    },
    researchSummary: research
      ? {
          financialPerformance: research.financialPerformance,
          importantMetrics: Array.isArray(research.importantMetrics) ? research.importantMetrics.slice(0, 6) : [],
          keyFindings: Array.isArray(research.keyFindings) ? research.keyFindings.slice(0, 6) : [],
          dataGaps: research.dataGaps,
        }
      : null,
    bullCase: bull
      ? {
          thesis: bull.thesis,
          arguments: Array.isArray(bull.bullishArguments) ? bull.bullishArguments.slice(0, 5) : [],
          keyAssumptions: bull.keyAssumptions,
        }
      : null,
    bearCase: bear
      ? {
          thesis: bear.thesis,
          arguments: Array.isArray(bear.bearishArguments) ? bear.bearishArguments.slice(0, 5) : [],
          marketRisks: Array.isArray(bear.marketRisks) ? bear.marketRisks.slice(0, 4) : [],
        }
      : null,
    dataAvailability: report.dataAvailability,
  };

  const compactJson = JSON.stringify(compact);
  const sourceLines = sources
    .slice(0, 40)
    .map((s) => `[${s.id}] ${s.title}`)
    .join("\n");

  const contextText =
    `REPORT CONTEXT (${doc.symbol}):\n${compactJson}\n\n` +
    `VALID SOURCE IDs: ${[...validSourceIds].join(", ") || "NONE"}\n` +
    `SOURCES:\n${sourceLines}`;

  return {
    contextText,
    validSourceIds,
    symbol: String(report.symbol ?? doc.symbol),
    companyName: typeof report.companyName === "string" ? report.companyName : doc.companyName ?? null,
    createdAt: report.createdAt ?? doc.createdAt,
    reportTextLower: `${compactJson}\n${sourceLines}`.toLowerCase(),
  };
}

export async function answerReportQuestion(
  id: string,
  message: string,
  history: Array<{ role: "user" | "assistant"; content: string }> = [],
): Promise<ReportChatReply> {
  // Always load report context exclusively by the requested report ID
  const doc = await getResearchById(id);
  const { contextText, validSourceIds, symbol, companyName, createdAt, reportTextLower } = buildGroundedReportContext(doc);

  // Enforce strict report-scoped boundaries BEFORE invoking Groq
  const scope = evaluateReportChatScope(message, {
    reportId: id,
    symbol,
    companyName,
    createdAt,
    reportTextLower,
  });

  if (!scope.allowed) {
    logger.info({ researchId: id, symbol, blockReason: scope.reason }, "Report assistant blocked out-of-scope question");
    return {
      reply: scope.reply,
      citations: [],
      model: "scope-guard",
      scopeBlocked: true,
      blockReason: scope.reason,
    };
  }

  const model = env.GROQ_MODEL_FAST;
  const companyLabel = companyName && companyName !== symbol ? companyName : symbol;
  const systemPrompt = buildSystemPrompt(companyLabel, symbol);

  const messages: Groq.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: `${systemPrompt}\n\n${contextText}` },
    ...history.slice(-6).map((h) => ({ role: h.role, content: h.content })),
    { role: "user", content: message },
  ];

  logger.info(
    { researchId: id, symbol, model, dedicatedChatKey: Boolean(env.GROQ_API_KEY_1) },
    "Report assistant question received",
  );

  let completion: Groq.Chat.Completions.ChatCompletion | null = null;
  for (let attempt = 0; attempt <= 2; attempt++) {
    try {
      completion = await groqChatClient.chat.completions.create({
        model,
        messages,
        temperature: 0.2,
        max_tokens: 900,
      });
      break;
    } catch (err) {
      const errType = classifyGroqError(err);
      if ((errType === "rate_limit" || errType === "server" || errType === "timeout") && attempt < 2) {
        const delayMs = computeBackoffMs(attempt, parseRetryDelayMs(err), 1500);
        logger.warn({ researchId: id, errType, attempt: attempt + 1, delayMs }, "Report chat retrying after transient Groq error");
        await sleep(delayMs);
        continue;
      }
      throw err;
    }
  }

  const rawReply = completion?.choices[0]?.message?.content?.trim();
  if (!rawReply) {
    throw AppError.upstream("Assistant returned an empty response. Please try again.");
  }

  // Normalize any accidental markdown links like [F4](http://...#source-F4) into clean [F4] tags
  const reply = rawReply.replace(/\[([FS]\d+)\]\([^)]+\)/gi, "[$1]");

  const found = new Set<string>();
  const bracketBlocks = reply.matchAll(/\[([^\]]+)\]/g);
  for (const block of bracketBlocks) {
    const ids = block[1].matchAll(/\b([FS]\d+)\b/gi);
    for (const m of ids) {
      const cid = m[1].toUpperCase();
      if (validSourceIds.has(cid)) found.add(cid);
    }
  }

  return {
    reply,
    citations: [...found],
    model: completion?.model ?? model,
  };
}
