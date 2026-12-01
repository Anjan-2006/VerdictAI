import { ExternalLink } from "lucide-react";
import type { FinalReport, RecoveredMetric, ResearchDocument } from "../../types/api";
import { formatDate } from "../../utils/format";
import { resolveVerifiableSourceUrl, sanitizeHttpUrl } from "../../utils/sourceLinks";

export function SourcesAndQualitySection({ report, doc }: { report: FinalReport; doc: ResearchDocument }) {
  const finSources = report.sources.filter((s) => s.type === "financial_data");
  const webSources = report.sources.filter((s) => s.type === "web");

  const recovered: RecoveredMetric[] =
    report.financialAnalysis.facts.recoveredMetrics ?? doc.financialData?.recoveredData?.recoveredMetrics ?? [];

  const completeness = report.workflowSummary?.financialDataCompleteness;
  const availEntries = Object.entries(report.dataAvailability ?? {}).filter(([k]) => k !== "webResearch");
  const primaryApiCount = completeness?.primaryApi ?? availEntries.filter(([, s]) => s === "available").length;
  const unavailableCount = completeness?.unavailable ?? availEntries.filter(([, s]) => s !== "available").length;
  const verifiedFallbackCount =
    completeness?.verifiedFallback ?? recovered.filter((m) => m.provenance === "tavily_verified").length;
  const estimatedCount = completeness?.estimated ?? recovered.filter((m) => m.provenance === "estimated").length;

  return (
    <>
      {/* 8. Citations and Sources */}
      <section id="sources" className="scroll-mt-8 space-y-5 border-t pt-8" style={{ borderColor: "var(--border-subtle)" }}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-editorial text-xl font-semibold" style={{ color: "var(--text-primary)" }}>
            Citations and sources
          </h2>
          {report.citationAudit && (
            <span className="text-xs tabular-nums" style={{ color: "var(--text-secondary)" }}>
              {report.citationAudit.citedClaimSlots}/{report.citationAudit.totalClaimSlots} claims cited ·{" "}
              {report.citationAudit.removedInvalidIds} invalid IDs stripped
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                Financial data verification ({finSources.length})
              </h3>
              <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                Opens public source pages
              </span>
            </div>
            <ul
              className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[var(--radius-md)] border text-xs"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              {finSources.map((s) => {
                const resolved = resolveVerifiableSourceUrl(s, report.symbol);
                return (
                  <li key={s.id} id={`source-${s.id}`} className="source-item flex scroll-mt-10 items-start gap-2.5 px-3.5 py-3">
                    <span
                      className="shrink-0 rounded-[var(--radius-sm)] border px-1.5 py-0.5 font-semibold tabular-nums"
                      style={{ backgroundColor: "var(--accent-primary-soft)", borderColor: "var(--accent-primary-border)", color: "var(--accent-primary)" }}
                    >
                      {s.id}
                    </span>
                    <div className="min-w-0 flex-1">
                      <a
                        href={resolved.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium hover:underline break-words"
                        style={{ color: "var(--text-primary)" }}
                      >
                        <span>{s.title}</span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                      </a>
                      <div className="mt-0.5" style={{ color: "var(--text-muted)" }}>
                        {resolved.label} · Retrieved {formatDate(s.retrievedAt)}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
              Web research sources ({webSources.length})
            </h3>
            {webSources.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                No web research sources were retrieved.
              </p>
            ) : (
              <ul
                className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[var(--radius-md)] border text-xs"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                {webSources.map((s) => {
                  const resolved = resolveVerifiableSourceUrl(s, report.symbol);
                  return (
                    <li key={s.id} id={`source-${s.id}`} className="source-item flex scroll-mt-10 items-start gap-2.5 px-3.5 py-3">
                      <span
                        className="shrink-0 rounded-[var(--radius-sm)] border px-1.5 py-0.5 font-semibold tabular-nums"
                        style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
                      >
                        {s.id}
                      </span>
                      <div className="min-w-0 flex-1">
                        <a
                          href={resolved.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium hover:underline break-words"
                          style={{ color: "var(--text-primary)" }}
                        >
                          <span>{s.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                        </a>
                        <div className="mt-0.5" style={{ color: "var(--text-muted)" }}>
                          {resolved.domain}
                          {s.publishedDate ? ` · Published ${formatDate(s.publishedDate)}` : ""}
                          {s.cited ? " · Cited in report" : ""}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* 9. Data Quality & Provenance */}
      <section id="data-quality" className="scroll-mt-8 space-y-5 border-t pt-8" style={{ borderColor: "var(--border-subtle)" }}>
        <div>
          <h2 className="font-editorial text-xl font-semibold" style={{ color: "var(--text-primary)" }}>
            Data quality and provenance
          </h2>
          <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            Breakdown of primary API datasets, verified filing recoveries, derived estimates, and unavailable data.
          </p>
        </div>

        <div
          className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-md)] border sm:grid-cols-4"
          style={{ backgroundColor: "var(--border-subtle)", borderColor: "var(--border-subtle)" }}
        >
          {[
            { label: "Primary API datasets", value: String(primaryApiCount), color: "var(--bull)" },
            { label: "Verified fallback metrics", value: String(verifiedFallbackCount), color: "var(--accent-primary)" },
            { label: "Estimated metrics", value: String(estimatedCount), color: "var(--warn)" },
            { label: "Unavailable datasets", value: String(unavailableCount), color: "var(--text-secondary)" },
          ].map((stat) => (
            <div key={stat.label} className="p-3.5" style={{ backgroundColor: "var(--bg-surface)" }}>
              <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                {stat.label}
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums" style={{ color: stat.color }}>
                {stat.value}
              </div>
            </div>
          ))}
        </div>

        {/* Recovered financial metrics (explicitly showing cumulative / half-year basis!) */}
        {recovered.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
              Recovered financial metrics (official filings & verified fallback)
            </h3>
            <div className="overflow-x-auto rounded-[var(--radius-md)] border" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
              <table className="w-full min-w-[660px] border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b" style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}>
                    <th className="px-3.5 py-2.5 font-medium">Metric</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Reported value</th>
                    <th className="px-3.5 py-2.5 font-medium">Period & frequency</th>
                    <th className="px-3.5 py-2.5 font-medium">Basis</th>
                    <th className="px-3.5 py-2.5 font-medium">Provenance</th>
                    <th className="px-3.5 py-2.5 font-medium">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
                  {recovered.map((m, i) => (
                    <tr key={`${m.metric}-${m.reportingPeriod}-${i}`} className="align-top">
                      <td className="px-3.5 py-2.5 font-medium">{m.metric}</td>
                      <td className="px-3.5 py-2.5 text-right font-semibold">
                        {m.originalValue.toLocaleString()} {m.currency} {m.originalUnit}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div>{m.reportingPeriod}</div>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] capitalize">
                            {m.frequency.replace("_", " ")}
                          </span>
                          {m.isCumulative && (
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                              style={{ backgroundColor: "var(--warn-bg)", color: "var(--warn)" }}
                            >
                              Cumulative (not single quarter)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 capitalize">{m.consolidationBasis}</td>
                      <td className="px-3.5 py-2.5">
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                          style={{
                            backgroundColor: m.provenance === "tavily_verified" ? "var(--bull-bg)" : "var(--warn-bg)",
                            color: m.provenance === "tavily_verified" ? "var(--bull)" : "var(--warn)",
                          }}
                        >
                          {m.provenance}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5">
                        {sanitizeHttpUrl(m.sourceUrl) ? (
                          <a
                            href={sanitizeHttpUrl(m.sourceUrl)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 hover:underline"
                            style={{ color: "var(--accent-primary)" }}
                          >
                            <span>{m.sourceTitle}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ) : (
                          <span>{m.sourceTitle}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Dataset availability grid */}
        <div className="flex flex-wrap gap-2">
          {availEntries.map(([key, status]) => {
            const ok = status === "available";
            return (
              <span
                key={key}
                className="rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs"
                style={{
                  backgroundColor: ok ? "var(--bg-surface)" : "var(--warn-bg)",
                  borderColor: ok ? "var(--border-subtle)" : "var(--warn-border)",
                  color: ok ? "var(--text-secondary)" : "var(--warn)",
                }}
              >
                {key}: <strong className="font-medium">{status}</strong>
              </span>
            );
          })}
        </div>

        {/* Disclaimer */}
        <div
          className="rounded-[var(--radius-md)] border p-4 text-xs leading-relaxed"
          style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
        >
          <strong style={{ color: "var(--text-primary)" }}>Research disclaimer:</strong> {report.disclaimer}
        </div>
      </section>
    </>
  );
}

