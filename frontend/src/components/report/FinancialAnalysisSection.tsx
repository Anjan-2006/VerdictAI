import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTheme } from "../../hooks/useTheme";
import type { FinalReport, ResearchDocument } from "../../types/api";
import { formatCurrencyCompact, formatPercent, formatRatio } from "../../utils/format";
import { CitationPills } from "./CitationPills";

interface Props {
  report: FinalReport;
  doc: ResearchDocument;
}

export function FinancialAnalysisSection({ report, doc }: Props) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const chartColors = isDark
    ? {
        grid: "#223347",
        tick: "#9EB0C4",
        tooltipBg: "#131E2C",
        tooltipBorder: "#324963",
        tooltipText: "#E6EEF7",
        revenue: "#72A7DC",
        netIncome: "#4B6F94",
        opCf: "#5E93C7",
        freeCf: "#48B484",
      }
    : {
        grid: "#DCE3EC",
        tick: "#4A5B6E",
        tooltipBg: "#FFFFFF",
        tooltipBorder: "#C2CDD9",
        tooltipText: "#142233",
        revenue: "#183654",
        netIncome: "#5B82A6",
        opCf: "#2C557D",
        freeCf: "#1B6A4A",
      };
  const [periodView, setPeriodView] = useState<"annual" | "quarterly">("annual");

  const facts = report.financialAnalysis.facts;
  const priceCurrency = report.companyOverview.facts?.currency ?? null;
  const stmtCurrency =
    facts.incomeStatements?.[0]?.currency ??
    facts.balanceSheets?.[0]?.currency ??
    facts.cashFlowStatements?.[0]?.currency ??
    priceCurrency;
  const currencyDiffers = Boolean(priceCurrency && stmtCurrency && priceCurrency !== stmtCurrency);

  const qtrIncome = doc.financialData?.quarterlyIncomeStatements?.data ?? null;
  const qtrCashFlow = doc.financialData?.quarterlyCashFlowStatements?.data ?? null;
  const hasQuarterly = Boolean(qtrIncome?.length || qtrCashFlow?.length);

  const incomeRows = periodView === "annual" ? facts.incomeStatements : qtrIncome;
  const cashRows = periodView === "annual" ? facts.cashFlowStatements : qtrCashFlow;
  const balanceRows = periodView === "annual" ? facts.balanceSheets : (doc.financialData?.quarterlyBalanceSheets?.data ?? null);

  // Build chronological chart data (oldest -> newest) using real retrieved statements only
  const incomeChartData = (facts.incomeStatements ?? [])
    .slice(0, 5)
    .reverse()
    .map((s) => ({
      period: s.fiscalYear ?? s.date?.slice(0, 4) ?? "—",
      Revenue: s.revenue != null ? Number((s.revenue / 1e9).toFixed(2)) : null,
      "Net Income": s.netIncome != null ? Number((s.netIncome / 1e9).toFixed(2)) : null,
    }))
    .filter((d) => d.Revenue != null || d["Net Income"] != null);

  const cashChartData = (facts.cashFlowStatements ?? [])
    .slice(0, 5)
    .reverse()
    .map((s) => ({
      period: s.fiscalYear ?? s.date?.slice(0, 4) ?? "—",
      "Operating CF": s.operatingCashFlow != null ? Number((s.operatingCashFlow / 1e9).toFixed(2)) : null,
      "Free CF": s.freeCashFlow != null ? Number((s.freeCashFlow / 1e9).toFixed(2)) : null,
    }))
    .filter((d) => d["Operating CF"] != null || d["Free CF"] != null);

  const derived = facts.computedMetrics;
  const ratios = facts.latestRatios;
  const km = facts.latestKeyMetrics;
  const interp = report.financialAnalysis.interpretation;

  return (
    <section id="financial-analysis" className="scroll-mt-8 space-y-6 border-t pt-8" style={{ borderColor: "var(--border-subtle)" }}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-editorial text-xl font-semibold" style={{ color: "var(--text-primary)" }}>
            Financial analysis
          </h2>
          <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            Retrieved statements ({stmtCurrency ?? "currency n/a"}) separated from AI interpretation.
          </p>
        </div>

        {hasQuarterly && (
          <div
            role="tablist"
            aria-label="Statement reporting frequency"
            className="inline-flex rounded-[var(--radius-md)] border p-0.5 text-xs"
            style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}
          >
            {(["annual", "quarterly"] as const).map((tab) => (
              <button
                key={tab}
                role="tab"
                type="button"
                aria-selected={periodView === tab}
                onClick={() => setPeriodView(tab)}
                className="rounded-[var(--radius-sm)] px-3 py-1.5 font-medium capitalize transition-colors"
                style={{
                  backgroundColor: periodView === tab ? "var(--bg-surface)" : "transparent",
                  color: periodView === tab ? "var(--text-primary)" : "var(--text-secondary)",
                }}
              >
                {tab}
              </button>
            ))}
          </div>
        )}
      </div>

      {currencyDiffers && (
        <div
          className="rounded-[var(--radius-md)] border px-4 py-3 text-xs leading-relaxed"
          style={{ backgroundColor: "var(--warn-bg)", borderColor: "var(--warn-border)", color: "var(--warn)" }}
        >
          Currency notice: Stock price trades in <strong>{priceCurrency}</strong> while financial statements are reported
          in <strong>{stmtCurrency}</strong>. Figures below preserve their original reporting currencies without conversion.
        </div>
      )}

      {/* Key derived & valuation metrics table strip */}
      <div
        className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-md)] border sm:grid-cols-4"
        style={{ backgroundColor: "var(--border-subtle)", borderColor: "var(--border-subtle)" }}
      >
        {[
          { label: "Revenue growth (YoY)", value: formatPercent(derived.revenueGrowthYoY) },
          { label: "Gross margin", value: formatPercent(derived.grossMargin) },
          { label: "Operating margin", value: formatPercent(derived.operatingMargin) },
          { label: "Net margin", value: formatPercent(derived.netMargin) },
          { label: "Free cash flow margin", value: formatPercent(derived.freeCashFlowMargin) },
          { label: "Debt to equity", value: formatRatio(derived.debtToEquity) },
          { label: "P/E ratio", value: formatRatio(ratios?.priceToEarnings) },
          { label: "EV / EBITDA", value: formatRatio(km?.evToEbitda) },
        ].map((m) => (
          <div key={m.label} className="p-3.5" style={{ backgroundColor: "var(--bg-surface)" }}>
            <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
              {m.label}
            </div>
            <div className="mt-1 text-base font-semibold tabular-nums" style={{ color: "var(--text-primary)" }}>
              {m.value}
            </div>
          </div>
        ))}
      </div>

      {/* Real multi-year charts (only rendered if real statement rows exist) */}
      {(incomeChartData.length >= 2 || cashChartData.length >= 2) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {incomeChartData.length >= 2 && (
            <div className="rounded-[var(--radius-md)] border p-4" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
              <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                Annual revenue & net income ({stmtCurrency ?? ""} billions)
              </h3>
              <div className="mt-3 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={incomeChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                    <XAxis dataKey="period" tick={{ fontSize: 12, fill: chartColors.tick }} />
                    <YAxis tick={{ fontSize: 12, fill: chartColors.tick }} width={46} />
                    <Tooltip
                      contentStyle={{ backgroundColor: chartColors.tooltipBg, borderColor: chartColors.tooltipBorder, color: chartColors.tooltipText, borderRadius: 6, fontSize: 12 }}
                      formatter={(val: number) => [`${val.toLocaleString()}B ${stmtCurrency ?? ""}`, undefined]}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Revenue" fill={chartColors.revenue} radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Net Income" fill={chartColors.netIncome} radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {cashChartData.length >= 2 && (
            <div className="rounded-[var(--radius-md)] border p-4" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
              <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                Annual operating & free cash flow ({stmtCurrency ?? ""} billions)
              </h3>
              <div className="mt-3 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={cashChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                    <XAxis dataKey="period" tick={{ fontSize: 12, fill: chartColors.tick }} />
                    <YAxis tick={{ fontSize: 12, fill: chartColors.tick }} width={46} />
                    <Tooltip
                      contentStyle={{ backgroundColor: chartColors.tooltipBg, borderColor: chartColors.tooltipBorder, color: chartColors.tooltipText, borderRadius: 6, fontSize: 12 }}
                      formatter={(val: number) => [`${val.toLocaleString()}B ${stmtCurrency ?? ""}`, undefined]}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Operating CF" fill={chartColors.opCf} radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Free CF" fill={chartColors.freeCf} radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Income Statement Table */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
          {periodView === "annual" ? "Annual" : "Quarterly"} income statement
        </h3>
        {incomeRows && incomeRows.length > 0 ? (
          <div className="overflow-x-auto rounded-[var(--radius-md)] border" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
            <table className="w-full min-w-[560px] border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b" style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}>
                  <th className="px-3.5 py-2.5 font-medium">Period</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">Revenue</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">Gross profit</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">Operating income</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">Net income</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">Diluted EPS</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
                {incomeRows.slice(0, 6).map((row, idx) => (
                  <tr key={`${row.date}-${idx}`}>
                    <td className="px-3.5 py-2.5 font-medium" style={{ color: "var(--text-primary)" }}>
                      {periodView === "quarterly" ? `${row.period ?? ""} ${row.date ?? ""}`.trim() : row.fiscalYear ?? row.date ?? "—"}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">{formatCurrencyCompact(row.revenue, row.currency ?? stmtCurrency)}</td>
                    <td className="px-3.5 py-2.5 text-right">{formatCurrencyCompact(row.grossProfit, row.currency ?? stmtCurrency)}</td>
                    <td className="px-3.5 py-2.5 text-right">{formatCurrencyCompact(row.operatingIncome, row.currency ?? stmtCurrency)}</td>
                    <td className="px-3.5 py-2.5 text-right">{formatCurrencyCompact(row.netIncome, row.currency ?? stmtCurrency)}</td>
                    <td className="px-3.5 py-2.5 text-right">{row.epsDiluted != null ? row.epsDiluted.toFixed(2) : "Unavailable"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            {periodView === "quarterly" ? "Quarterly income statements unavailable from primary provider." : "Annual income statements unavailable."}
          </p>
        )}
      </div>

      {/* Balance Sheet & Cash Flow Summary Tables */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-2">
          <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            {periodView === "annual" ? "Annual" : "Quarterly"} balance sheet
          </h3>
          {balanceRows && balanceRows.length > 0 ? (
            <div className="overflow-x-auto rounded-[var(--radius-md)] border" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
              <table className="w-full min-w-[380px] border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b" style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}>
                    <th className="px-3 py-2 font-medium">Period</th>
                    <th className="px-3 py-2 text-right font-medium">Cash & ST inv.</th>
                    <th className="px-3 py-2 text-right font-medium">Total debt</th>
                    <th className="px-3 py-2 text-right font-medium">Equity</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
                  {balanceRows.slice(0, 5).map((row, idx) => (
                    <tr key={`${row.date}-${idx}`}>
                      <td className="px-3 py-2 font-medium">{periodView === "quarterly" ? row.date ?? "—" : row.fiscalYear ?? row.date ?? "—"}</td>
                      <td className="px-3 py-2 text-right">{formatCurrencyCompact(row.cashAndShortTermInvestments ?? row.cashAndEquivalents, row.currency ?? stmtCurrency)}</td>
                      <td className="px-3 py-2 text-right">{formatCurrencyCompact(row.totalDebt, row.currency ?? stmtCurrency)}</td>
                      <td className="px-3 py-2 text-right">{formatCurrencyCompact(row.totalEquity, row.currency ?? stmtCurrency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Balance sheet data unavailable for this frequency.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            {periodView === "annual" ? "Annual" : "Quarterly"} cash flow
          </h3>
          {cashRows && cashRows.length > 0 ? (
            <div className="overflow-x-auto rounded-[var(--radius-md)] border" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
              <table className="w-full min-w-[380px] border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b" style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}>
                    <th className="px-3 py-2 font-medium">Period</th>
                    <th className="px-3 py-2 text-right font-medium">Operating CF</th>
                    <th className="px-3 py-2 text-right font-medium">CapEx</th>
                    <th className="px-3 py-2 text-right font-medium">Free CF</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
                  {cashRows.slice(0, 5).map((row, idx) => (
                    <tr key={`${row.date}-${idx}`}>
                      <td className="px-3 py-2 font-medium">{periodView === "quarterly" ? row.date ?? "—" : row.fiscalYear ?? row.date ?? "—"}</td>
                      <td className="px-3 py-2 text-right">{formatCurrencyCompact(row.operatingCashFlow, row.currency ?? stmtCurrency)}</td>
                      <td className="px-3 py-2 text-right">{formatCurrencyCompact(row.capitalExpenditure, row.currency ?? stmtCurrency)}</td>
                      <td className="px-3 py-2 text-right">{formatCurrencyCompact(row.freeCashFlow, row.currency ?? stmtCurrency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div
              className="rounded-[var(--radius-md)] border p-3.5 text-xs leading-relaxed"
              style={{ backgroundColor: "var(--warn-bg)", borderColor: "var(--warn-border)", color: "var(--warn)" }}
            >
              {periodView === "quarterly"
                ? "Quarterly cash flow statements are unavailable from the primary provider. See Data Quality below for any verified filing recoveries (such as half-year cumulative statements)."
                : "Annual cash flow statements unavailable."}
            </div>
          )}
        </div>
      </div>

      {/* Analyst narrative interpretation (clearly labeled AI interpretation) */}
      {interp && (
        <div className="rounded-[var(--radius-md)] border p-5 space-y-3" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
              Financial performance commentary
            </h3>
            <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              AI interpretation of retrieved facts
            </span>
          </div>
          <p className="text-sm leading-relaxed" style={{ color: "var(--text-primary)" }}>
            {interp.summary}
          </p>
          <dl className="grid grid-cols-1 gap-3 pt-1 text-sm sm:grid-cols-2">
            {[
              { k: "Revenue trend", v: interp.revenueTrend },
              { k: "Profitability", v: interp.profitability },
              { k: "Balance sheet", v: interp.balanceSheet },
              { k: "Cash flow", v: interp.cashFlow },
            ].map((item) => (
              <div key={item.k} className="border-t pt-2.5" style={{ borderColor: "var(--border-subtle)" }}>
                <dt className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  {item.k}
                </dt>
                <dd className="mt-1 leading-relaxed" style={{ color: "var(--text-primary)" }}>
                  {item.v}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {report.financialAnalysis.importantMetrics?.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            Highlighted decision metrics
          </h3>
          <div className="divide-y rounded-[var(--radius-md)] border" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
            {report.financialAnalysis.importantMetrics.map((m, idx) => (
              <div key={idx} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <div className="min-w-0 flex-1">
                  <span className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                    {m.name}
                  </span>
                  <span className="ml-2 text-xs" style={{ color: "var(--text-muted)" }}>
                    ({m.period})
                  </span>
                  <p className="mt-0.5 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {m.interpretation}
                    <CitationPills ids={m.sourceIds} />
                  </p>
                </div>
                <div className="shrink-0 text-sm font-semibold tabular-nums" style={{ color: "var(--text-primary)" }}>
                  {m.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

