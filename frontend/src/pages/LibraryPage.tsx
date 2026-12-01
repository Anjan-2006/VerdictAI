import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Bookmark, Download, FilePlus2, MessageSquareText, Search, Trash2 } from "lucide-react";
import { api } from "../services/api";
import type { OverallStance, ResearchListItem, ResearchStatus } from "../types/api";
import { exportReportToPdf } from "../utils/exportPdf";
import { formatDate, isTerminalStatus } from "../utils/format";
import { getBookmarkedIds, removeReportLocalState, toggleBookmark } from "../utils/workspaceStore";
import { Button, EmptyState, ErrorState, SkeletonRows, StanceBadge, StatusBadge } from "../components/ui/Primitives";
import { useToast } from "../components/ui/Toast";

const STATUS_OPTIONS: Array<{ value: "" | ResearchStatus; label: string }> = [
  { value: "", label: "All statuses" },
  { value: "completed", label: "Completed" },
  { value: "completed_with_errors", label: "Partial report" },
  { value: "failed", label: "Failed" },
  { value: "pending", label: "Queued" },
];

const VERDICT_OPTIONS: Array<{ value: "" | OverallStance; label: string }> = [
  { value: "", label: "All verdicts" },
  { value: "positive", label: "Positive" },
  { value: "cautiously_positive", label: "Cautiously positive" },
  { value: "neutral", label: "Neutral" },
  { value: "cautiously_negative", label: "Cautiously negative" },
  { value: "negative", label: "Negative" },
];

export function LibraryPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const queryParam = searchParams.get("q") || "";
  const statusParam = (searchParams.get("status") || "") as "" | ResearchStatus;
  const verdictParam = (searchParams.get("verdict") || "") as "" | OverallStance;
  const sortParam = (searchParams.get("sort") || "newest") as "newest" | "oldest";

  const [searchInput, setSearchInput] = useState(queryParam);
  const [items, setItems] = useState<ResearchListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bookmarks, setBookmarks] = useState<string[]>(() => getBookmarkedIds());
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listResearch({
        page: 1,
        limit: 50,
        status: statusParam || undefined,
      });
      setItems(res.items);
      setTotal(res.pagination.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load research library.");
    } finally {
      setLoading(false);
    }
  }, [statusParam]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateParams = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (v && v.trim()) p.set(k, v.trim());
      else p.delete(k);
    }
    setSearchParams(p);
  };

  const filteredItems = useMemo(() => {
    const q = queryParam.trim().toLowerCase();
    const list = items.filter((item) => {
      if (q) {
        const hay = `${item.symbol} ${item.companyName ?? ""} ${item.researchQuestion}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (verdictParam && item.overallStance !== verdictParam) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return sortParam === "oldest" ? diff : -diff;
    });
  }, [items, queryParam, verdictParam, sortParam]);

  const handleDownloadPdf = async (item: ResearchListItem) => {
    setExportingId(item.id);
    try {
      const fullDoc = await api.getResearch(item.id);
      exportReportToPdf(fullDoc);
      notify(`Downloaded PDF for ${item.symbol}.`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to generate PDF.", "error");
    } finally {
      setExportingId(null);
    }
  };

  const handleToggleBookmark = (id: string) => {
    const next = toggleBookmark(id);
    setBookmarks(next);
  };

  const handleDelete = async (item: ResearchListItem) => {
    const ok = window.confirm(`Delete the research report for ${item.companyName ?? item.symbol} (${item.symbol})? This cannot be undone.`);
    if (!ok) return;

    setDeletingId(item.id);
    try {
      await api.deleteResearch(item.id);
      removeReportLocalState(item.id);
      setBookmarks(getBookmarkedIds());
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      setTotal((prev) => Math.max(0, prev - 1));
      notify(`Deleted ${item.symbol} report.`, "info");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to delete report.", "error");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div
        className="flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-[28px]" style={{ color: "var(--text-primary)" }}>
            Research library
          </h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--text-secondary)" }}>
            Complete archive of {total} generated investment research {total === 1 ? "report" : "reports"}.
          </p>
        </div>
        <Button variant="primary" onClick={() => navigate("/new")}>
          <FilePlus2 className="h-4 w-4" />
          New analysis
        </Button>
      </div>

      {/* Search, Status, Verdict & Sort controls */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          updateParams({ q: searchInput });
        }}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center"
      >
        <div className="relative flex-1 lg:min-w-[240px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
            style={{ color: "var(--text-muted)" }}
          />
          <input
            type="search"
            aria-label="Search by company name or ticker"
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              updateParams({ q: e.target.value });
            }}
            placeholder="Search company name or ticker…"
            className="w-full rounded-[var(--radius-md)] border py-2 pl-9 pr-3 text-sm"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          />
        </div>

        <select
          aria-label="Filter by status"
          value={statusParam}
          onChange={(e) => updateParams({ status: e.target.value })}
          className="rounded-[var(--radius-md)] border px-3 py-2 text-sm"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
        >
          {STATUS_OPTIONS.map((opt) => (
            <option key={opt.value || "all"} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by verdict"
          value={verdictParam}
          onChange={(e) => updateParams({ verdict: e.target.value })}
          className="rounded-[var(--radius-md)] border px-3 py-2 text-sm"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
        >
          {VERDICT_OPTIONS.map((opt) => (
            <option key={opt.value || "all"} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Sort reports"
          value={sortParam}
          onChange={(e) => updateParams({ sort: e.target.value })}
          className="rounded-[var(--radius-md)] border px-3 py-2 text-sm"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>

        {(queryParam || statusParam || verdictParam || sortParam !== "newest") && (
          <Button
            variant="ghost"
            onClick={() => {
              setSearchInput("");
              setSearchParams({});
            }}
          >
            Reset
          </Button>
        )}
      </form>

      {loading && <SkeletonRows rows={6} />}
      {!loading && error && <ErrorState title="Unable to load library" message={error} onRetry={() => void load()} />}
      {!loading && !error && filteredItems.length === 0 && (
        <EmptyState
          title="No matching reports"
          description="Try adjusting your search, status, or verdict filters, or generate a new research memo."
          action={
            <Button variant="primary" onClick={() => navigate("/new")}>
              New analysis
            </Button>
          }
        />
      )}

      {!loading && !error && filteredItems.length > 0 && (
        <div
          className="overflow-x-auto rounded-[var(--radius-md)] border"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr
                className="border-b text-xs font-medium"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Investment question</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Arbiter verdict</th>
                <th className="px-4 py-3 text-right">Confidence</th>
                <th className="px-4 py-3 text-right">Date</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
              {filteredItems.map((item) => {
                const isDone = isTerminalStatus(item.status);
                const dest = isDone ? `/research/${item.id}` : `/research/${item.id}/progress`;
                const isBookmarked = bookmarks.includes(item.id);
                const canExport = item.status === "completed" || item.status === "completed_with_errors";

                return (
                  <tr key={item.id} className="transition-colors hover:bg-[var(--bg-canvas)]">
                    <td className="px-4 py-3.5 align-top">
                      <button
                        type="button"
                        onClick={() => navigate(dest)}
                        className="text-left hover:underline"
                      >
                        <div className="font-semibold tabular-nums" style={{ color: "var(--text-primary)" }}>
                          {item.symbol}
                        </div>
                        <div className="max-w-[160px] truncate text-xs" style={{ color: "var(--text-secondary)" }}>
                          {item.companyName ?? "—"}
                        </div>
                      </button>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <button
                        type="button"
                        onClick={() => navigate(dest)}
                        className="line-clamp-2 max-w-sm text-left leading-snug hover:underline"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {item.researchQuestion}
                      </button>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <StanceBadge stance={item.overallStance} />
                    </td>
                    <td className="px-4 py-3.5 text-right align-top tabular-nums">
                      {item.confidence?.score != null ? `${item.confidence.score}/100` : "—"}
                    </td>
                    <td
                      className="px-4 py-3.5 text-right align-top text-xs whitespace-nowrap tabular-nums"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {formatDate(item.createdAt)}
                    </td>
                    <td className="px-4 py-3.5 text-right align-top whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggleBookmark(item.id)}
                          aria-label={isBookmarked ? "Remove bookmark" : "Bookmark report"}
                          title={isBookmarked ? "Remove bookmark" : "Bookmark report"}
                          className="rounded-[var(--radius-sm)] p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
                          style={{ color: isBookmarked ? "var(--accent-primary)" : "var(--text-muted)" }}
                        >
                          <Bookmark className="h-4 w-4" fill={isBookmarked ? "currentColor" : "none"} />
                        </button>
                        {canExport && (
                          <>
                            <button
                              type="button"
                              onClick={() => navigate(`/research/${item.id}#ask-ai`)}
                              aria-label={`Ask AI about ${item.symbol} report`}
                              title="Ask AI about this report"
                              className="rounded-[var(--radius-sm)] p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              <MessageSquareText className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDownloadPdf(item)}
                              disabled={exportingId === item.id}
                              aria-label={`Download PDF for ${item.symbol}`}
                              title="Download PDF"
                              className="rounded-[var(--radius-sm)] p-1.5 transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              <Download className="h-4 w-4" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete(item)}
                          disabled={deletingId === item.id}
                          aria-label={`Delete ${item.symbol} report`}
                          title="Delete report"
                          className="rounded-[var(--radius-sm)] p-1.5 transition-colors hover:bg-[var(--bear-bg)] hover:text-[var(--bear)] disabled:opacity-40"
                          style={{ color: "var(--text-muted)" }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                        <Button variant="secondary" size="sm" onClick={() => navigate(dest)}>
                          {isDone ? "Open" : "Track"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
