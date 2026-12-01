import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bookmark, Clock, FilePlus2, Loader2, MessageSquareText, RefreshCw } from "lucide-react";
import { api } from "../services/api";
import type { ResearchListItem } from "../types/api";
import { formatDate, isTerminalStatus } from "../utils/format";
import { getBookmarkedIds, getRecentlyViewedIds } from "../utils/workspaceStore";
import { Button, EmptyState, ErrorState, SkeletonRows, StanceBadge, StatusBadge } from "../components/ui/Primitives";

/**
 * Dashboard — Focused Research Workspace (distinct from Research Library).
 * Shows:
 *  - Active (in-progress) analyses
 *  - Real backend Research Activity counts (never fabricated)
 *  - Recently Viewed reports (max 3)
 *  - Bookmarked reports
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<ResearchListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [bookmarkIds, setBookmarkIds] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setRecentIds(getRecentlyViewedIds());
    setBookmarkIds(getBookmarkedIds());
    try {
      const res = await api.listResearch({ page: 1, limit: 50 });
      setItems(res.items);
      setTotal(res.pagination.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load workspace activity.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const activeRuns = useMemo(() => items.filter((item) => !isTerminalStatus(item.status)), [items]);

  const recentlyViewed = useMemo(() => {
    const matched = recentIds.map((id) => byId.get(id)).filter((x): x is ResearchListItem => Boolean(x));
    return matched.slice(0, 3);
  }, [recentIds, byId]);

  const bookmarked = useMemo(
    () => bookmarkIds.map((id) => byId.get(id)).filter((x): x is ResearchListItem => Boolean(x)),
    [bookmarkIds, byId],
  );

  const completedCount = useMemo(() => items.filter((i) => i.status === "completed").length, [items]);
  const partialOrFailedCount = useMemo(
    () => items.filter((i) => i.status === "completed_with_errors" || i.status === "failed").length,
    [items],
  );

  return (
    <div className="space-y-8">
      {/* Clean Workspace Header */}
      <div
        className="flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-[28px]" style={{ color: "var(--text-primary)" }}>
            Equity research desk
          </h1>
          <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            Monitor active multi-agent runs, pick up recently opened memos, or launch a new company investigation.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="secondary" size="md" onClick={() => void load()} aria-label="Refresh workspace">
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <Button variant="primary" size="md" onClick={() => navigate("/new")}>
            <FilePlus2 className="h-4 w-4" />
            New analysis
          </Button>
        </div>
      </div>

      {loading && <SkeletonRows rows={4} />}
      {!loading && error && <ErrorState title="Unable to load workspace" message={error} onRetry={() => void load()} />}

      {!loading && !error && (
        <>
          {/* Real Backend Research Activity Summary */}
          <section aria-label="Research activity summary">
            <div
              className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-md)] border sm:grid-cols-4"
              style={{ backgroundColor: "var(--border-subtle)", borderColor: "var(--border-subtle)" }}
            >
              {[
                { label: "Total reports", value: total, tone: "var(--text-primary)" },
                { label: "Completed", value: completedCount, tone: "var(--bull)" },
                { label: "Active runs", value: activeRuns.length, tone: "var(--accent-primary)" },
                { label: "Partial or failed", value: partialOrFailedCount, tone: "var(--text-secondary)" },
              ].map((stat) => (
                <div key={stat.label} className="p-4" style={{ backgroundColor: "var(--bg-surface)" }}>
                  <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    {stat.label}
                  </div>
                  <div className="mt-1 text-xl font-semibold tabular-nums" style={{ color: stat.tone }}>
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Active Research Section */}
          <section aria-labelledby="active-heading" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 id="active-heading" className="font-display text-lg font-semibold" style={{ color: "var(--text-primary)" }}>
                Active research
              </h2>
              {activeRuns.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs" style={{ color: "var(--accent-primary)" }}>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {activeRuns.length} running
                </span>
              )}
            </div>

            {activeRuns.length === 0 ? (
              <div
                className="flex flex-col gap-3 rounded-[var(--radius-md)] border px-5 py-4 text-sm sm:flex-row sm:items-center sm:justify-between"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                <span style={{ color: "var(--text-secondary)" }}>No research workflows are currently running.</span>
                <Button variant="secondary" size="sm" onClick={() => navigate("/new")}>
                  Start a new analysis
                </Button>
              </div>
            ) : (
              <ul
                className="divide-y rounded-[var(--radius-md)] border"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                {activeRuns.map((run) => (
                  <li
                    key={run.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5">
                        <span className="font-semibold tabular-nums">{run.symbol}</span>
                        <StatusBadge status={run.status} />
                      </div>
                      <p className="mt-1 truncate text-sm" style={{ color: "var(--text-secondary)" }}>
                        {run.researchQuestion}
                      </p>
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => navigate(`/research/${run.id}/progress`)}>
                      View progress
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Two-column workspace: Recently Viewed (max 3) + Bookmarked Reports */}
          {total === 0 ? (
            <EmptyState
              title="Your workspace is empty"
              description="Start your first multi-agent analysis with a US, Indian NSE, or international stock ticker."
              action={
                <Button variant="primary" onClick={() => navigate("/new")}>
                  <FilePlus2 className="h-4 w-4" />
                  Start first analysis
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Recently Viewed (last 2-3 opened reports) */}
              <section aria-labelledby="recent-viewed-heading" className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <h2 id="recent-viewed-heading" className="flex items-center gap-2 font-display text-lg font-semibold">
                    <Clock className="h-4 w-4" style={{ color: "var(--text-muted)" }} aria-hidden="true" />
                    Recently viewed
                  </h2>
                  <Link
                    to="/library"
                    className="text-xs font-medium underline-offset-4 hover:underline"
                    style={{ color: "var(--accent-primary)" }}
                  >
                    Browse all {total} in library
                  </Link>
                </div>

                {recentlyViewed.length === 0 ? (
                  <div
                    className="rounded-[var(--radius-md)] border p-5 text-sm"
                    style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
                  >
                    Reports you open from the{" "}
                    <Link to="/library" className="font-medium underline" style={{ color: "var(--accent-primary)" }}>
                      Research library
                    </Link>{" "}
                    will appear here for quick access.
                  </div>
                ) : (
                  <ul
                    className="divide-y rounded-[var(--radius-md)] border"
                    style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                  >
                    {recentlyViewed.map((item) => (
                      <li key={item.id} className="p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <Link
                              to={`/research/${item.id}`}
                              className="font-semibold tabular-nums hover:underline"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {item.symbol}
                            </Link>
                            <span className="ml-2 text-xs" style={{ color: "var(--text-muted)" }}>
                              {item.companyName ?? ""}
                            </span>
                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                              {item.researchQuestion}
                            </p>
                          </div>
                          <StanceBadge stance={item.overallStance} />
                        </div>
                        <div className="mt-3 flex items-center justify-between text-xs">
                          <span className="tabular-nums" style={{ color: "var(--text-muted)" }}>
                            {formatDate(item.createdAt)}
                            {item.confidence?.score != null ? ` · ${item.confidence.score}/100` : ""}
                          </span>
                          <div className="flex items-center gap-3">
                            {item.status === "completed" && (
                              <Link
                                to={`/research/${item.id}#ask-ai`}
                                className="inline-flex items-center gap-1 font-medium hover:underline"
                                style={{ color: "var(--accent-primary)" }}
                              >
                                <MessageSquareText className="h-3.5 w-3.5" />
                                Ask AI
                              </Link>
                            )}
                            <Link
                              to={`/research/${item.id}`}
                              className="font-medium hover:underline"
                              style={{ color: "var(--text-primary)" }}
                            >
                              Open memo
                            </Link>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Bookmarked Reports */}
              <section aria-labelledby="bookmarks-heading" className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <h2 id="bookmarks-heading" className="flex items-center gap-2 font-display text-lg font-semibold">
                    <Bookmark className="h-4 w-4" style={{ color: "var(--text-muted)" }} aria-hidden="true" />
                    Bookmarked reports
                  </h2>
                  <span className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {bookmarked.length} saved
                  </span>
                </div>

                {bookmarked.length === 0 ? (
                  <div
                    className="rounded-[var(--radius-md)] border p-5 text-sm"
                    style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
                  >
                    Bookmark any report from the Research Library or report header to pin it here.
                  </div>
                ) : (
                  <ul
                    className="divide-y rounded-[var(--radius-md)] border"
                    style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                  >
                    {bookmarked.slice(0, 5).map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <Link
                            to={`/research/${item.id}`}
                            className="font-semibold tabular-nums hover:underline"
                            style={{ color: "var(--text-primary)" }}
                          >
                            {item.symbol}
                          </Link>
                          <span className="ml-2 text-xs" style={{ color: "var(--text-muted)" }}>
                            {item.companyName ?? ""}
                          </span>
                          <p className="mt-0.5 truncate text-xs" style={{ color: "var(--text-secondary)" }}>
                            {item.researchQuestion}
                          </p>
                        </div>
                        <StanceBadge stance={item.overallStance} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
