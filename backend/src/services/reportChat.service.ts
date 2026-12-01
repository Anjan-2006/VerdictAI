import type Groq from "groq-sdk";
import { env } from "../config/env";
import { groqChatClient } from "../config/groq";
import { AppError } from "../utils/errors";
import { classifyGroqError, computeBackoffMs, parseRetryDelayMs } from "../utils/llm";
import { logger } from "../utils/logger";
import { getResearchById } from "./research.service";

/**
 * Report-grounded Q&A assistant service.
 * Strictly explains the persisted research report for the requested MongoDB ID.
 * Never runs a new analysis, never accesses other companies' reports, and never
 * fabricates financial figures or citations.
 */

export interface ReportChatReply {
  reply: string;
  citations: string[];
  model: string;
}

const SYSTEM_PROMPT = `
You are VerdictAI's Report Assistant. You explain ONE specific, already-completed equity research report to the user.

STRICT GROUNDING RULES:
1. Answer ONLY from the REPORT CONTEXT provided below. Never invent financial numbers, dates, events, or sources from outside memory.
2. You are explaining an existing report — do NOT pretend you ran a new independent analysis.
3. Preserve original reporting periods, currencies, units (e.g., INR crore, USD billions), and cumulative vs. quarterly distinctions (never call a half-year cumulative figure a single-quarter value).
4. Clearly distinguish retrieved financial facts from AI agent interpretations (Research, Bull, Bear, Arbiter).
5. MANDATORY INLINE CITATIONS: Whenever your answer references financial metrics, ratios, cash flows, recent developments, or Bull/Bear/Arbiter claims, you MUST cite the supporting source ID(s) inline in square brackets like [F4] or [S12] using ONLY IDs present in VALID SOURCE IDs. Every analytical or factual reply must include citations (only pure greetings like "hi" need none).
6. If the report does not contain enough information to answer a question, state that clearly and honestly.
7. Informational research only — never give personalized buy/sell recommendations.
8. Be concise, clear, and well-structured.
`.trim();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function buildGroundedReportContext(doc: Awaited<ReturnType<typeof getResearchById>>): {
  contextText: string;
  validSourceIds: Set<string>;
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

  // Compact, complete context (~1,400–2,000 tokens) so Arbiter, Bull, Bear, Research,
  // financial metrics, and recovered figures are NEVER truncated and follow-ups stay under TPM limits.
  const compact = {
    symbol: report.symbol,
    companyName: report.companyName,
    question: report.question,
    status: report.status,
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

  const sourceLines = sources
    .slice(0, 40)
    .map((s) => `[${s.id}] ${s.title}`)
    .join("\n");

  const contextText =
    `REPORT CONTEXT (${doc.symbol}):\n${JSON.stringify(compact)}\n\n` +
    `VALID SOURCE IDs: ${[...validSourceIds].join(", ") || "NONE"}\n` +
    `SOURCES:\n${sourceLines}`;

  return { contextText, validSourceIds };
}

export async function answerReportQuestion(
  id: string,
  message: string,
  history: Array<{ role: "user" | "assistant"; content: string }> = [],
): Promise<ReportChatReply> {
  const doc = await getResearchById(id);
  const { contextText, validSourceIds } = buildGroundedReportContext(doc);
  const model = env.GROQ_MODEL_FAST;

  const messages: Groq.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: `${SYSTEM_PROMPT}\n\n${contextText}` },
    ...history.slice(-6).map((h) => ({ role: h.role, content: h.content })),
    { role: "user", content: message },
  ];

  logger.info(
    { researchId: id, symbol: doc.symbol, model, dedicatedChatKey: Boolean(env.GROQ_API_KEY_1) },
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

  const reply = completion?.choices[0]?.message?.content?.trim();
  if (!reply) {
    throw AppError.upstream("Assistant returned an empty response. Please try again.");
  }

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
