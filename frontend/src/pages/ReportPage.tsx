import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Bookmark, Download, ExternalLink, MessageSquareText, Trash2 } from "lucide-react";
import { api } from "../services/api";
import type { ResearchDocument } from "../types/api";
import { exportReportToPdf } from "../utils/exportPdf";
import { sanitizeHttpUrl } from "../utils/sourceLinks";
import {
  formatCurrencyCompact,
  formatDate,
  formatDuration,
  formatPercent,
  formatPrice,
  isTerminalStatus,
} from "../utils/format";
import { getBookmarkedIds, recordRecentlyViewed, removeReportLocalState, toggleBookmark } from "../utils/workspaceStore";
import { CompanyLogo } from "../components/ui/CompanyLogo";
import { Button, ErrorState, SkeletonRows, StanceBadge, StatusBadge } from "../components/ui/Primitives";
import { useToast } from "../components/ui/Toast";
import { CitationPills } from "../components/report/CitationPills";
import { FinancialAnalysisSection } from "../components/report/FinancialAnalysisSection";
import { DebateAndArbiterSection } from "../components/report/DebateAndArbiterSection";
import { SourcesAndQualitySection } from "../components/report/SourcesAndQualitySection";
import { ReportChatPanel } from "../components/report/ReportChatPanel";

const SECTIONS = [
  { id: "overview", label: "Company overview" },
  { id: "verdict", label: "Arbiter verdict" },
  { id: "financial-analysis", label: "Financial analysis" },
  { id: "research-findings", label: "Research findings" },
  { id: "bull-case", label: "Bull case" },
  { id: "bear-case", label: "Bear case" },
  { id: "arbiter-analysis", label: "Arbiter analysis" },
  { id: "sources", label: "Citations & sources" },
  { id: "data-quality", label: "Data quality" },
];

export function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const { notify } = useToast();

  const [doc, setDoc] = useState<ResearchDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Closed by default so the report remains the centre of the experience; opens on Ask AI click or #ask-ai link
  const [chatOpen, setChatOpen] = useState(hash === "#ask-ai");
  const [chatWidth, setChatWidth] = useState(360);
  const draggingRef = useRef(false);

  const startResize = useCallback((startX: number) => {
    const startW = chatWidth;
    draggingRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      // Dragging left increases chat width; dragging right decreases it
      const delta = startX - e.clientX;
      const next = Math.min(680, Math.max(300, startW + delta));
      setChatWidth(next);
    };
    const onUp = () => {
      draggingRef.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, [chatWidth]);

  useEffect(() => {
    if (hash === "#ask-ai") setChatOpen(true);
  }, [hash]);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.getResearch(id);
      if (!isTerminalStatus(data.status)) {
        navigate(`/research/${id}/progress`, { replace: true });
        return;
      }
      recordRecentlyViewed(data.id);
      setIsBookmarked(getBookmarkedIds().includes(data.id));
      setDoc(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load research report.");
    } finally {
      setLoading(false);
    }
  }, [id, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <SkeletonRows rows={6} />
      </div>
    );
  }

  if (error || !doc) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <ErrorState title="Could not load research report" message={error ?? "Report not found."} onRetry={() => void load()} />
        <Link to="/library" className="inline-block text-sm font-medium underline" style={{ color: "var(--accent-primary)" }}>
          Back to research library
        </Link>
      </div>
    );
  }

  const report = doc.finalReport;
  if (!report) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <ErrorState title="Final report unavailable" message={doc.error ?? "This research run did not produce a final report."} />
        <Button variant="secondary" onClick={() => navigate("/new")}>
          Run a new analysis
        </Button>
      </div>
    );
  }

  const profile = report.companyOverview.facts;
  const quote = report.stockAnalysis.facts.quote;
  const perf = report.stockAnalysis.facts.performance;
  const arbiter = report.arbiterAnalysis.data;
  const research = report.researchFindings.data;

  return (
    <div className={chatOpen ? "lg:flex lg:items-start lg:gap-0" : "xl:grid xl:grid-cols-[minmax(0,1fr)_184px] xl:gap-10"}>
      {/* Central Research Report */}
      <article className="min-w-0 flex-1 space-y-6">
        {/* Top back link & report header */}
        <div>
          <Link
            to="/library"
            className="inline-flex items-center gap-1.5 text-xs font-medium hover:underline"
            style={{ color: "var(--text-secondary)" }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Research library
          </Link>

          <header id="overview" className="mt-3 scroll-mt-8 border-b pb-5" style={{ borderColor: "var(--border-subtle)" }}>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3.5 min-w-0">
                <CompanyLogo
                  symbol={report.symbol}
                  companyName={report.companyName}
                  website={profile?.website}
                  imageUrl={profile?.image}
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold tabular-nums" style={{ color: "var(--accent-primary)" }}>
                      {report.symbol}
                    </span>
                    {profile?.exchange && (
                      <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                        · {profile.exchange}
                      </span>
                    )}
                    <StatusBadge status={report.status} />
                  </div>
                  <h1
                    className="mt-1 font-editorial text-2xl font-semibold leading-tight sm:text-[32px]"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {report.companyName ?? report.symbol}
                  </h1>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const next = toggleBookmark(doc.id);
                    const saved = next.includes(doc.id);
                    setIsBookmarked(saved);
                    notify(saved ? "Report bookmarked." : "Bookmark removed.", "info");
                  }}
                  aria-label={isBookmarked ? "Remove bookmark" : "Bookmark report"}
                >
                  <Bookmark className="h-3.5 w-3.5" fill={isBookmarked ? "currentColor" : "none"} />
                  {isBookmarked ? "Saved" : "Bookmark"}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    try {
                      exportReportToPdf(doc);
                      notify(`Downloaded PDF for ${report.symbol}.`, "success");
                    } catch (err) {
                      notify(err instanceof Error ? err.message : "Failed to generate PDF.", "error");
                    }
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PDF
                </Button>
                <Button
                  variant={chatOpen ? "secondary" : "primary"}
                  size="sm"
                  onClick={() => setChatOpen((v) => !v)}
                  aria-expanded={chatOpen}
                >
                  <MessageSquareText className="h-3.5 w-3.5" />
                  {chatOpen ? "Hide AI" : "Ask AI"}
                </Button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={async () => {
                    const ok = window.confirm(
                      `Delete the research report for ${report.companyName ?? report.symbol} (${report.symbol})? This cannot be undone.`,
                    );
                    if (!ok) return;
                    setDeleting(true);
                    try {
                      await api.deleteResearch(doc.id);
                      removeReportLocalState(doc.id);
                      notify(`Deleted ${report.symbol} report.`, "info");
                      navigate("/library", { replace: true });
                    } catch (err) {
                      notify(err instanceof Error ? err.message : "Failed to delete report.", "error");
                      setDeleting(false);
                    }
                  }}
                  aria-label="Delete report"
                  title="Delete report"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border transition-colors hover:bg-[var(--bear-bg)] hover:text-[var(--bear)] disabled:opacity-40"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <p className="mt-4 text-[15px] leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              {report.question}
            </p>

            <div className="mt-3.5 flex flex-wrap gap-x-5 gap-y-1.5 text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
              <span>Generated {formatDate(report.createdAt)}</span>
              {doc.durationMs != null && <span>Runtime {formatDuration(doc.durationMs)}</span>}
              {profile?.sector && <span>{profile.sector}</span>}
              {profile?.industry && <span>{profile.industry}</span>}
              {sanitizeHttpUrl(profile?.website) && (
                <a
                  href={sanitizeHttpUrl(profile?.website)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:underline"
                  style={{ color: "var(--accent-primary)" }}
                >
                  Investor site
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </header>

          {/* Compact Market & Company Overview strip */}
          <div
            className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-md)] border sm:grid-cols-4"
            style={{ backgroundColor: "var(--border-subtle)", borderColor: "var(--border-subtle)" }}
          >
            {[
              { label: "Share price", value: formatPrice(quote?.price, profile?.currency) },
              { label: "Market cap", value: formatCurrencyCompact(quote?.marketCap ?? profile?.marketCap, profile?.currency) },
              { label: "1-year return", value: formatPercent(perf?.return1Y) },
              { label: "Max 1Y drawdown", value: formatPercent(perf?.maxDrawdown1Y) },
            ].map((cell) => (
              <div key={cell.label} className="px-4 py-3" style={{ backgroundColor: "var(--bg-surface)" }}>
                <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                  {cell.label}
                </div>
                <div className="mt-1 text-base font-semibold tabular-nums" style={{ color: "var(--text-primary)" }}>
                  {cell.value}
                </div>
              </div>
            ))}
          </div>

          {report.companyOverview.interpretation && (
            <div className="mt-5 space-y-3 text-[14.5px] leading-[1.68]" style={{ color: "var(--text-primary)" }}>
              <p>{report.companyOverview.interpretation.overview}</p>
              <p style={{ color: "var(--text-secondary)" }}>{report.companyOverview.interpretation.businessModel}</p>
            </div>
          )}
        </div>

        {/* 2. Arbiter's Final Verdict — primary editorial focal callout */}
        <section
          id="verdict"
          className="scroll-mt-8 rounded-[var(--radius-md)] border-l-4 border-y border-r p-5 sm:p-6"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            borderLeftColor: "var(--accent-primary)",
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4" style={{ borderColor: "var(--border-subtle)" }}>
            <div>
              <h2 className="font-editorial text-xl font-semibold" style={{ color: "var(--text-primary)" }}>
                Arbiter&apos;s final verdict
              </h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                Independent synthesis of Research, Bull, and Bear agents — informational only, not financial advice.
              </p>
            </div>

            {arbiter && (
              <div className="flex flex-wrap items-center gap-3">
                <StanceBadge stance={arbiter.overallStance} />
                <div className="text-right tabular-nums">
                  <div className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                    {arbiter.confidence.score}/100 confidence
                  </div>
                  <div className="text-[11px] capitalize" style={{ color: "var(--text-muted)" }}>
                    {arbiter.confidence.level} certainty
                  </div>
                </div>
              </div>
            )}
          </div>

          {!arbiter ? (
            <p className="mt-4 text-sm" style={{ color: "var(--warn)" }}>
              No final verdict was issued because the Arbiter stage did not complete ({report.arbiterAnalysis.error ?? report.arbiterAnalysis.status}).
            </p>
          ) : (
            <div className="mt-4 space-y-3.5">
              <div>
                <div className="text-xs font-semibold" style={{ color: "var(--accent-primary)" }}>
                  Answer to research question
                </div>
                <p className="mt-1.5 text-[15px] font-medium leading-[1.65]" style={{ color: "var(--text-primary)" }}>
                  {arbiter.answerToResearchQuestion}
                </p>
              </div>
              <p className="text-[14.5px] leading-[1.68]" style={{ color: "var(--text-secondary)" }}>
                {arbiter.overallAssessment}
              </p>
              <p className="border-t pt-3 text-xs leading-relaxed" style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}>
                <strong style={{ color: "var(--text-primary)" }}>Confidence rationale:</strong> {arbiter.confidence.explanation}
              </p>
            </div>
          )}
        </section>

        {/* 3. Financial Analysis */}
        <FinancialAnalysisSection report={report} doc={doc} />

        {/* 4. Research Agent Findings */}
        <section id="research-findings" className="scroll-mt-8 space-y-6 border-t pt-8" style={{ borderColor: "var(--border-subtle)" }}>
          <h2 className="font-editorial text-xl font-semibold" style={{ color: "var(--text-primary)" }}>
            Research Agent findings
          </h2>

          {!research ? (
            <p className="text-sm" style={{ color: "var(--warn)" }}>
              Research Agent did not complete ({report.researchFindings.error ?? report.researchFindings.status}).
            </p>
          ) : (
            <div className="space-y-6">
              {research.keyFindings.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                    Key evidence-backed findings
                  </h3>
                  <ul className="divide-y border-y" style={{ borderColor: "var(--border-subtle)" }}>
                    {research.keyFindings.map((f, i) => (
                      <li key={i} className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-baseline sm:gap-3">
                        <span
                          className="w-fit shrink-0 rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-medium capitalize"
                          style={{ backgroundColor: "var(--bg-subtle)", color: "var(--text-secondary)" }}
                        >
                          {f.category}
                        </span>
                        <span className="text-[14.5px] leading-[1.65]" style={{ color: "var(--text-primary)" }}>
                          {f.finding}
                          <CitationPills ids={f.sourceIds} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {report.recentDevelopments.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                    Recent developments
                  </h3>
                  <ul className="divide-y border-y" style={{ borderColor: "var(--border-subtle)" }}>
                    {report.recentDevelopments.map((d, i) => (
                      <li key={i} className="py-3.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                            {d.title}
                          </span>
                          <span className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                            {d.date}
                          </span>
                        </div>
                        <p className="mt-1 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                          {d.summary}
                          <CitationPills ids={d.sources.map((s) => s.id)} />
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {research.dataGaps.length > 0 && (
                <div className="rounded-[var(--radius-md)] border px-4 py-3.5 text-xs" style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}>
                  <div className="font-semibold" style={{ color: "var(--text-primary)" }}>
                    Noted data gaps &amp; uncertainties
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4" style={{ color: "var(--text-secondary)" }}>
                    {research.dataGaps.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 5, 6, 7: Bull Case, Bear Case, Arbiter Analysis */}
        <DebateAndArbiterSection report={report} />

        {/* 8 & 9: Citations, Sources, Data Quality & Provenance */}
        <SourcesAndQualitySection report={report} doc={doc} />
      </article>

      {/* Right Column: EITHER Draggable Resizable Sticky AI Chat Panel OR Compact Table of Contents */}
      {chatOpen ? (
        <>
          {/* Desktop drag-to-resize divider (drag right-to-left to expand chat) */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize AI assistant panel"
            title="Drag left or right to resize AI panel"
            onMouseDown={(e) => startResize(e.clientX)}
            className="hidden lg:flex lg:w-5 lg:shrink-0 lg:cursor-col-resize lg:items-center lg:justify-center group"
          >
            <span
              className="h-14 w-1 rounded-full transition-colors group-hover:bg-[var(--accent-primary)]"
              style={{ backgroundColor: "var(--border-strong)" }}
            />
          </div>

          {/* Desktop sticky right-side chat panel */}
          <aside className="hidden lg:block lg:shrink-0" style={{ width: `${chatWidth}px` }}>
            <div className="sticky top-6 h-[calc(100vh-3rem)]">
              <ReportChatPanel
                doc={doc}
                report={report}
                onClose={() => setChatOpen(false)}
                isWide={chatWidth >= 500}
                onToggleWide={() => setChatWidth((w) => (w >= 500 ? 360 : 560))}
              />
            </div>
          </aside>

          {/* Tablet / Mobile slide-in drawer so the report is never squeezed */}
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="fixed inset-0 bg-black/35" onClick={() => setChatOpen(false)} aria-hidden="true" />
            <div className="fixed inset-y-0 right-0 w-full max-w-md p-3">
              <ReportChatPanel doc={doc} report={report} onClose={() => setChatOpen(false)} />
            </div>
          </div>
        </>
      ) : (
        <aside className="hidden xl:block">
          <nav
            aria-label="Report sections"
            className="sticky top-8 space-y-1 border-l pl-4"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div className="pb-2 text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
              Contents
            </div>
            {SECTIONS.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                className="block py-1 text-xs transition-colors hover:text-[var(--accent-primary)]"
                style={{ color: "var(--text-secondary)" }}
              >
                {s.label}
              </a>
            ))}
          </nav>
        </aside>
      )}
    </div>
  );
}
