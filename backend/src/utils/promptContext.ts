import type { ResearchFindings } from "../schemas/agent.schema";
import type { ResearchContext, SourceReference, WebSearchResult } from "../types/financial.types";
import { compactNumber, percent, truncate } from "./normalize";

/**
 * Converts the (large) ResearchContext into compact, token-efficient text blocks for prompts.
 * All numbers come straight from retrieved data or deterministic calculations; missing values
 * are rendered as "UNAVAILABLE" so the LLM never has to guess.
 *
 * Token optimization:
 *  - Research Agent receives `buildFactSheet` (3-year statement trends + key ratios + currency/data notes)
 *    and top 10-12 Tavily articles (~220 char snippets).
 *  - Bull, Bear, and Arbiter receive `buildCompactFactSheet` (high-signal metrics & currency note only,
 *    no duplicated multi-year raw tables) plus `buildCompactResearchSummary` so prompts stay compact.
 */

const n = compactNumber;
const ratio = (v: number | null | undefined) => (v == null ? "UNAVAILABLE" : v.toFixed(2));

function detectCurrencyInfo(ctx: ResearchContext) {
  const priceCurrency = ctx.companyProfile.data?.currency ?? ctx.stockData.history.data?.[0]?.currency ?? null;
  const statementCurrency =
    ctx.financialData.incomeStatements.data?.[0]?.currency ??
    ctx.financialData.balanceSheets.data?.[0]?.currency ??
    ctx.financialData.cashFlowStatements.data?.[0]?.currency ??
    null;
  const currencyMismatch = Boolean(priceCurrency && statementCurrency && priceCurrency !== statementCurrency);
  return {
    priceCurrency: priceCurrency ?? "UNAVAILABLE",
    statementCurrency: statementCurrency ?? "UNAVAILABLE",
    ...(currencyMismatch
      ? {
          currencyNote: `Stock trades in ${priceCurrency} while financial statements are reported in ${statementCurrency}. Do NOT silently convert or mix currencies.`,
        }
      : {}),
  };
}

function summarizeRecoveredMetrics(ctx: ResearchContext) {
  const recovered = ctx.financialData.recoveredData?.recoveredMetrics ?? [];
  if (!recovered.length) return undefined;
  const sourceIdByUrl = new Map(ctx.sources.map((s) => [s.url, s.id]));
  return recovered.map((m) => ({
    metric: m.metric,
    value: `${m.originalValue} ${m.currency} ${m.originalUnit}`,
    period: m.reportingPeriod,
    frequency: m.frequency,
    isCumulative: m.isCumulative,
    basis: m.consolidationBasis,
    provenance: m.provenance,
    validation: m.validationStatus,
    sourceId: sourceIdByUrl.get(m.sourceUrl) ?? null,
    ...(m.notes ? { note: m.notes } : {}),
  }));
}

/** Full (yet concise) fact sheet for the Research Agent. */
export function buildFactSheet(ctx: ResearchContext): string {
  const p = ctx.companyProfile.data;
  const q = ctx.stockData.quote.data;
  const perf = ctx.stockData.performance;
  const fd = ctx.financialData;
  const d = fd.derived;
  const km = fd.keyMetrics.data?.[0];
  const rt = fd.ratios.data?.[0];

  const facts = {
    currencies: detectCurrencyInfo(ctx),
    company: p
      ? {
          name: p.companyName,
          symbol: ctx.symbol,
          exchange: p.exchange,
          sector: p.sector,
          industry: p.industry,
          country: p.country,
          ceo: p.ceo,
          employees: p.fullTimeEmployees,
          description: p.description ? truncate(p.description, 280) : "UNAVAILABLE",
          source: "F1",
        }
      : "UNAVAILABLE",
    quote: q
      ? {
          price: q.price,
          changePct: q.changePercent == null ? "UNAVAILABLE" : `${q.changePercent.toFixed(2)}%`,
          marketCap: n(q.marketCap ?? p?.marketCap),
          range52w: `${q.yearLow ?? "?"}-${q.yearHigh ?? "?"}`,
          beta: p?.beta ?? "UNAVAILABLE",
        }
      : "UNAVAILABLE",
    pricePerformance: perf
      ? {
          asOf: perf.asOf,
          r1M: percent(perf.return1M),
          r3M: percent(perf.return3M),
          r6M: percent(perf.return6M),
          r1Y: percent(perf.return1Y),
          distFrom52wHigh: percent(perf.distanceFrom52wHigh),
          vol: percent(perf.annualizedVolatility),
          maxDd1Y: percent(perf.maxDrawdown1Y),
        }
      : "UNAVAILABLE",
    // Last 3 annual periods keep trend visibility while cutting prompt size ~40%
    annualIncome3Y:
      fd.incomeStatements.data?.slice(0, 3).map((s) => ({
        fy: s.fiscalYear ?? s.date,
        rev: n(s.revenue),
        gp: n(s.grossProfit),
        opInc: n(s.operatingIncome),
        netInc: n(s.netIncome),
        eps: s.epsDiluted ?? "UNAVAILABLE",
      })) ?? "UNAVAILABLE",
    annualBalance2Y:
      fd.balanceSheets.data?.slice(0, 2).map((s) => ({
        fy: s.fiscalYear ?? s.date,
        cash: n(s.cashAndShortTermInvestments ?? s.cashAndEquivalents),
        debt: n(s.totalDebt),
        netDebt: n(s.netDebt),
        equity: n(s.totalEquity),
      })) ?? "UNAVAILABLE",
    annualCashFlow3Y:
      fd.cashFlowStatements.data?.slice(0, 3).map((s) => ({
        fy: s.fiscalYear ?? s.date,
        ocf: n(s.operatingCashFlow),
        capex: n(s.capitalExpenditure),
        fcf: n(s.freeCashFlow),
      })) ?? "UNAVAILABLE",
    quarterlyCoverage: {
      incomePeriods: fd.quarterlyIncomeStatements?.data?.length ?? 0,
      balancePeriods: fd.quarterlyBalanceSheets?.data?.length ?? 0,
      cashFlowPeriods: fd.quarterlyCashFlowStatements?.data?.length ?? 0,
      cashFlowStatus: fd.quarterlyCashFlowStatements?.status ?? "unavailable",
    },
    ...(summarizeRecoveredMetrics(ctx) ? { recoveredFinancialMetrics: summarizeRecoveredMetrics(ctx) } : {}),
    computedMetrics: {
      fy: d.latestFiscalYear,
      revGrowthYoY: percent(d.revenueGrowthYoY),
      revCagr: d.revenueCagr == null ? "UNAVAILABLE" : `${percent(d.revenueCagr)}/${d.revenueCagrYears}y`,
      niGrowthYoY: percent(d.netIncomeGrowthYoY),
      grossMargin: percent(d.grossMargin),
      opMargin: percent(d.operatingMargin),
      netMargin: percent(d.netMargin),
      fcfMargin: percent(d.freeCashFlowMargin),
      debtToEquity: ratio(d.debtToEquity),
      currentRatio: ratio(d.currentRatio),
    },
    valuationAndReturns: {
      pe: ratio(rt?.priceToEarnings),
      ps: ratio(rt?.priceToSales),
      pb: ratio(rt?.priceToBook),
      evToEbitda: ratio(km?.evToEbitda),
      roe: percent(km?.returnOnEquity),
      roic: percent(km?.returnOnInvestedCapital),
      divYield: percent(rt?.dividendYield, 2),
    },
  };

  return JSON.stringify(facts);
}

/**
 * Compact fact sheet for Bull, Bear, and Arbiter so they can verify numbers
 * without duplicating multi-year raw tables already summarized by Research Agent.
 */
export function buildCompactFactSheet(ctx: ResearchContext): string {
  const p = ctx.companyProfile.data;
  const q = ctx.stockData.quote.data;
  const perf = ctx.stockData.performance;
  const fd = ctx.financialData;
  const d = fd.derived;
  const inc0 = fd.incomeStatements.data?.[0];
  const bal0 = fd.balanceSheets.data?.[0];
  const cf0 = fd.cashFlowStatements.data?.[0];
  const km = fd.keyMetrics.data?.[0];
  const rt = fd.ratios.data?.[0];

  return JSON.stringify({
    symbol: ctx.symbol,
    company: p?.companyName ?? ctx.symbol,
    sector: p?.sector ?? "UNAVAILABLE",
    currencies: detectCurrencyInfo(ctx),
    price: q?.price ?? "UNAVAILABLE",
    marketCap: n(q?.marketCap ?? p?.marketCap),
    return1Y: percent(perf?.return1Y),
    maxDd1Y: percent(perf?.maxDrawdown1Y),
    latestFY: d.latestFiscalYear,
    revenue: n(inc0?.revenue),
    netIncome: n(inc0?.netIncome),
    fcf: n(cf0?.freeCashFlow),
    cash: n(bal0?.cashAndShortTermInvestments ?? bal0?.cashAndEquivalents),
    debt: n(bal0?.totalDebt),
    revGrowthYoY: percent(d.revenueGrowthYoY),
    grossMargin: percent(d.grossMargin),
    opMargin: percent(d.operatingMargin),
    netMargin: percent(d.netMargin),
    fcfMargin: percent(d.freeCashFlowMargin),
    debtToEquity: ratio(d.debtToEquity),
    pe: ratio(rt?.priceToEarnings),
    evToEbitda: ratio(km?.evToEbitda),
    roe: percent(km?.returnOnEquity),
    ...(summarizeRecoveredMetrics(ctx) ? { recoveredFinancialMetrics: summarizeRecoveredMetrics(ctx) } : {}),
  });
}

/** Compact Research Agent summary for downstream Bull/Bear/Arbiter prompts. */
export function buildCompactResearchSummary(findings: ResearchFindings | null): string {
  if (!findings) return "UNAVAILABLE - Research Agent did not complete. Work directly from the FACT SHEET.";
  return JSON.stringify({
    overview: truncate(findings.companyOverview, 260),
    financials: truncate(findings.financialPerformance.summary, 260),
    stock: truncate(findings.stockPerformance, 180),
    metrics: findings.importantMetrics.slice(0, 6).map((m) => `${m.name}=${m.value} (${m.period}) [${m.sourceIds.join(",")}]`),
    developments: findings.recentDevelopments.slice(0, 5).map((d) => `${d.title}: ${truncate(d.summary, 140)} [${d.sourceIds.join(",")}]`),
    findings: findings.keyFindings.slice(0, 6).map((f) => `[${f.category}] ${truncate(f.finding, 150)} [${f.sourceIds.join(",")}]`),
    dataGaps: findings.dataGaps.slice(0, 4),
  });
}

/**
 * Selects the most relevant web results (default 10-12 articles, ~220 char snippets)
 * preserving source IDs, dates, categories, and titles.
 */
export function buildNewsDigest(results: WebSearchResult[], snippetChars = 220, max = 10): string {
  if (!results.length) return "No web research results were retrieved.";
  const ranked = [...results]
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, max);

  return ranked
    .map(
      (r) =>
        `[${r.id}] ${r.publishedDate ? r.publishedDate.slice(0, 10) : "date n/a"} | ${r.category} | ${truncate(r.title, 90)} | ${truncate(r.snippet, snippetChars)}`,
    )
    .join("\n");
}

/**
 * Builds a clear, separated source catalog (Financial Data vs Web Research) with an
 * explicit list of valid IDs so agents never invent out-of-range citation IDs.
 */
export function buildSourceCatalog(sources: SourceReference[], maxWeb = 12): string {
  const fin = sources.filter((s) => s.type === "financial_data");
  const web = sources.filter((s) => s.type === "web").slice(0, maxWeb);
  const validIds = [...fin.map((s) => s.id), ...web.map((s) => s.id)];

  const lines: string[] = [
    `VALID SOURCE IDs (use ONLY these exact IDs): ${validIds.join(", ") || "NONE"}`,
    "FINANCIAL DATA SOURCES:",
    ...fin.map((s) => `[${s.id}] ${truncate(s.title, 80)} (${s.provider})`),
  ];
  if (web.length) {
    lines.push("WEB RESEARCH SOURCES:");
    lines.push(...web.map((s) => `[${s.id}] ${truncate(s.title, 85)}${s.publishedDate ? ` (${s.publishedDate.slice(0, 10)})` : ""}`));
  }
  return lines.join("\n");
}

export function buildDataGapsNote(ctx: ResearchContext): string {
  const notes = [...ctx.warnings];
  const curr = detectCurrencyInfo(ctx);
  if ("currencyNote" in curr && curr.currencyNote) notes.unshift(curr.currencyNote);
  return notes.length ? notes.slice(0, 8).map((w) => `- ${truncate(w, 160)}`).join("\n") : "- None";
}
