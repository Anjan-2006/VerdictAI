import { AlertCircle, ShieldAlert, TrendingDown, TrendingUp } from "lucide-react";
import type { FinalReport } from "../../types/api";
import { CitationPills } from "./CitationPills";

export function DebateAndArbiterSection({ report }: { report: FinalReport }) {
  const bull = report.bullAnalysis.data;
  const bear = report.bearAnalysis.data;
  const arbiter = report.arbiterAnalysis.data;

  return (
    <>
      {/* 5. Bull Case */}
      <section id="bull-case" className="scroll-mt-8 space-y-5 border-t pt-8" style={{ borderColor: "var(--border-subtle)" }}>
        <div className="flex items-center gap-2">
          <TrendingUp className="h-5 w-5" style={{ color: "var(--bull)" }} aria-hidden="true" />
          <h2 className="font-editorial text-xl font-semibold" style={{ color: "var(--text-primary)" }}>
            Bull case
          </h2>
        </div>

        {!bull ? (
          <div className="rounded-[var(--radius-md)] border p-4 text-sm" style={{ backgroundColor: "var(--warn-bg)", borderColor: "var(--warn-border)", color: "var(--warn)" }}>
            Bull Agent did not complete ({report.bullAnalysis.error ?? report.bullAnalysis.status}).
          </div>
        ) : (
          <div className="space-y-5">
            <blockquote
              className="border-l-2 pl-4 text-sm leading-relaxed"
              style={{ borderColor: "var(--bull)", color: "var(--text-primary)" }}
            >
              {bull.thesis}
            </blockquote>

            {bull.bullishArguments.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                  Core bullish arguments
                </h3>
                <ul className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-md)] border" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
                  {bull.bullishArguments.map((a, i) => (
                    <li key={i} className="p-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                          {a.argument}
                        </span>
                        <span
                          className="rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-medium capitalize"
                          style={{ backgroundColor: "var(--bull-bg)", color: "var(--bull)" }}
                        >
                          {a.strength}
                        </span>
                      </div>
                      <p className="mt-1 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                        {a.reasoning}
                        <CitationPills ids={a.sourceIds} />
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {bull.growthOpportunities.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Growth opportunities</h3>
                  <ul className="space-y-2.5 text-sm">
                    {bull.growthOpportunities.map((g, i) => (
                      <li key={i} className="rounded-[var(--radius-md)] border p-3.5" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
                        <div className="font-medium">{g.opportunity}</div>
                        <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                          {g.description}
                          <CitationPills ids={g.sourceIds} />
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {bull.competitiveAdvantages.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Competitive advantages</h3>
                  <ul className="space-y-2.5 text-sm">
                    {bull.competitiveAdvantages.map((c, i) => (
                      <li key={i} className="rounded-[var(--radius-md)] border p-3.5" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
                        <div className="font-medium">{c.advantage}</div>
                        <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                          {c.description}
                          <CitationPills ids={c.sourceIds} />
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {bull.keyAssumptions.length > 0 && (
              <div className="rounded-[var(--radius-md)] border p-4 text-xs" style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}>
                <div className="font-semibold" style={{ color: "var(--text-primary)" }}>
                  Key assumptions behind the bull case
                </div>
                <ul className="mt-2 list-disc space-y-1 pl-4" style={{ color: "var(--text-secondary)" }}>
                  {bull.keyAssumptions.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 6. Bear Case */}
      <section id="bear-case" className="scroll-mt-8 space-y-5 border-t pt-8" style={{ borderColor: "var(--border-subtle)" }}>
        <div className="flex items-center gap-2">
          <TrendingDown className="h-5 w-5" style={{ color: "var(--bear)" }} aria-hidden="true" />
          <h2 className="font-editorial text-xl font-semibold" style={{ color: "var(--text-primary)" }}>
            Bear case
          </h2>
        </div>

        {!bear ? (
          <div className="rounded-[var(--radius-md)] border p-4 text-sm" style={{ backgroundColor: "var(--warn-bg)", borderColor: "var(--warn-border)", color: "var(--warn)" }}>
            Bear Agent did not complete ({report.bearAnalysis.error ?? report.bearAnalysis.status}).
          </div>
        ) : (
          <div className="space-y-5">
            <blockquote
              className="border-l-2 pl-4 text-sm leading-relaxed"
              style={{ borderColor: "var(--bear)", color: "var(--text-primary)" }}
            >
              {bear.thesis}
            </blockquote>

            {bear.bearishArguments.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold">Core bearish arguments</h3>
                <ul className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-md)] border" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
                  {bear.bearishArguments.map((a, i) => (
                    <li key={i} className="p-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-medium">{a.argument}</span>
                        <span
                          className="rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-medium capitalize"
                          style={{ backgroundColor: "var(--bear-bg)", color: "var(--bear)" }}
                        >
                          {a.severity} severity
                        </span>
                      </div>
                      <p className="mt-1 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                        {a.reasoning}
                        <CitationPills ids={a.sourceIds} />
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {bear.competitiveThreats.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Competitive threats</h3>
                  <ul className="space-y-2.5 text-sm">
                    {bear.competitiveThreats.map((t, i) => (
                      <li key={i} className="rounded-[var(--radius-md)] border p-3.5" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
                        <div className="font-medium">{t.threat}</div>
                        <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                          {t.description}
                          <CitationPills ids={t.sourceIds} />
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {bear.marketRisks.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Market & structural risks</h3>
                  <ul className="space-y-2.5 text-sm">
                    {bear.marketRisks.map((r, i) => (
                      <li key={i} className="rounded-[var(--radius-md)] border p-3.5" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-medium">{r.risk}</span>
                          <span className="text-[11px] capitalize" style={{ color: "var(--text-muted)" }}>
                            {r.likelihood} likelihood
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                          {r.description}
                          <CitationPills ids={r.sourceIds} />
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {bear.challengedAssumptions.length > 0 && (
              <div className="rounded-[var(--radius-md)] border p-4 text-xs" style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}>
                <div className="font-semibold" style={{ color: "var(--text-primary)" }}>
                  Challenged assumptions
                </div>
                <ul className="mt-2 space-y-2" style={{ color: "var(--text-secondary)" }}>
                  {bear.challengedAssumptions.map((c, i) => (
                    <li key={i}>
                      <strong style={{ color: "var(--text-primary)" }}>{c.assumption}:</strong> {c.challenge}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 7. Arbiter Analysis */}
      <section id="arbiter-analysis" className="scroll-mt-8 space-y-5 border-t pt-8" style={{ borderColor: "var(--border-subtle)" }}>
        <h2 className="font-editorial text-xl font-semibold" style={{ color: "var(--text-primary)" }}>
          Arbiter analysis
        </h2>

        {!arbiter ? (
          <div className="flex items-start gap-2.5 rounded-[var(--radius-md)] border p-4 text-sm" style={{ backgroundColor: "var(--warn-bg)", borderColor: "var(--warn-border)", color: "var(--warn)" }}>
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Arbiter Agent did not run ({report.arbiterAnalysis.error ?? report.arbiterAnalysis.status}). VerdictAI requires
              both Bull and Bear analyses before issuing a balanced verdict.
            </span>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-[var(--radius-md)] border p-4" style={{ backgroundColor: "var(--bull-bg)", borderColor: "var(--bull-border)" }}>
                <div className="text-xs font-semibold" style={{ color: "var(--bull)" }}>
                  Strongest bullish argument
                </div>
                <div className="mt-1.5 text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                  {arbiter.strongestBullishArgument.argument}
                </div>
                <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {arbiter.strongestBullishArgument.whyItMatters}
                  <CitationPills ids={arbiter.strongestBullishArgument.sourceIds} />
                </p>
              </div>

              <div className="rounded-[var(--radius-md)] border p-4" style={{ backgroundColor: "var(--bear-bg)", borderColor: "var(--bear-border)" }}>
                <div className="text-xs font-semibold" style={{ color: "var(--bear)" }}>
                  Strongest bearish argument
                </div>
                <div className="mt-1.5 text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                  {arbiter.strongestBearishArgument.argument}
                </div>
                <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {arbiter.strongestBearishArgument.whyItMatters}
                  <CitationPills ids={arbiter.strongestBearishArgument.sourceIds} />
                </p>
              </div>
            </div>

            {arbiter.conflictingClaims.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold">Where Bull and Bear disagree</h3>
                <div className="overflow-x-auto rounded-[var(--radius-md)] border" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
                  <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b" style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}>
                        <th className="px-3.5 py-2.5 font-medium">Topic</th>
                        <th className="px-3.5 py-2.5 font-medium">Bull view</th>
                        <th className="px-3.5 py-2.5 font-medium">Bear view</th>
                        <th className="px-3.5 py-2.5 font-medium">Arbiter evaluation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
                      {arbiter.conflictingClaims.map((c, i) => (
                        <tr key={i} className="align-top">
                          <td className="px-3.5 py-3 font-medium" style={{ color: "var(--text-primary)" }}>{c.topic}</td>
                          <td className="px-3.5 py-3 leading-relaxed" style={{ color: "var(--text-secondary)" }}>{c.bullView}</td>
                          <td className="px-3.5 py-3 leading-relaxed" style={{ color: "var(--text-secondary)" }}>{c.bearView}</td>
                          <td className="px-3.5 py-3 leading-relaxed" style={{ color: "var(--text-primary)" }}>{c.evaluation}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {arbiter.keyFactorsToMonitor.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Key factors to monitor</h3>
                  <ul className="space-y-2 text-sm">
                    {arbiter.keyFactorsToMonitor.map((f, i) => (
                      <li key={i} className="rounded-[var(--radius-md)] border p-3.5" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
                        <div className="font-medium">{f.factor}</div>
                        <p className="mt-0.5 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                          {f.why}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-3 rounded-[var(--radius-md)] border p-4" style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}>
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  <ShieldAlert className="h-4 w-4" style={{ color: "var(--warn)" }} aria-hidden="true" />
                  Evidence quality & uncertainties
                </div>
                <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {arbiter.evidenceQuality}
                </p>
                {arbiter.importantRisks.length > 0 && (
                  <ul className="list-disc space-y-1 pl-4 text-xs" style={{ color: "var(--text-primary)" }}>
                    {arbiter.importantRisks.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="rounded-[var(--radius-md)] border p-5" style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}>
              <h3 className="text-sm font-semibold">Final balanced conclusion</h3>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-primary)" }}>
                {arbiter.balancedConclusion}
              </p>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

