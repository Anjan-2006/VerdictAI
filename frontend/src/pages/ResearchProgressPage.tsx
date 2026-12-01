import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertCircle, CheckCircle2, Clock, Loader2, MinusCircle } from "lucide-react";
import { api } from "../services/api";
import type { NodeName, NodeRunStatus, ResearchStatusResponse } from "../types/api";
import { formatDateTime, formatDuration, isTerminalStatus } from "../utils/format";
import { Button, ErrorState, SkeletonRows, StatusBadge } from "../components/ui/Primitives";

function deriveNodeStatus(data: ResearchStatusResponse, node: NodeName): NodeRunStatus {
  const explicit = data.nodeStatus?.[node];
  if (explicit) return explicit;
  // Derive running state strictly from backend workflow status — never fabricate completion
  if (node === "collect_data" && data.status === "collecting_data") return "running";
  if (node === "research_agent" && data.status === "researching") return "running";
  if ((node === "bull_agent" || node === "bear_agent") && data.status === "debating") return "running";
  if (node === "arbiter_agent" && data.status === "arbitrating") return "running";
  if (node === "final_report" && data.status === "finalizing") return "running";
  return "pending";
}

function StageCard({
  title,
  subtitle,
  status,
  error,
}: {
  title: string;
  subtitle: string;
  status: NodeRunStatus;
  error?: string;
}) {
  const styles =
    status === "completed"
      ? { border: "var(--bull-border)", bg: "var(--bg-surface)", iconColor: "var(--bull)", label: "Completed" }
      : status === "running"
        ? { border: "var(--accent-primary)", bg: "var(--accent-primary-soft)", iconColor: "var(--accent-primary)", label: "Running" }
        : status === "failed"
          ? { border: "var(--bear-border)", bg: "var(--bear-bg)", iconColor: "var(--bear)", label: "Failed" }
          : status === "skipped"
            ? { border: "var(--warn-border)", bg: "var(--warn-bg)", iconColor: "var(--warn)", label: "Skipped" }
            : { border: "var(--border-subtle)", bg: "var(--bg-surface)", iconColor: "var(--text-muted)", label: "Pending" };

  return (
    <div
      className="rounded-[var(--radius-md)] border p-4 transition-colors"
      style={{ borderColor: styles.border, backgroundColor: styles.bg }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 shrink-0" style={{ color: styles.iconColor }} aria-hidden="true">
            {status === "completed" && <CheckCircle2 className="h-4 w-4" />}
            {status === "running" && <Loader2 className="h-4 w-4 animate-spin" />}
            {status === "failed" && <AlertCircle className="h-4 w-4" />}
            {status === "skipped" && <MinusCircle className="h-4 w-4" />}
            {status === "pending" && <Clock className="h-4 w-4" />}
          </span>
          <div>
            <div className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
              {title}
            </div>
            <p className="mt-0.5 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              {subtitle}
            </p>
          </div>
        </div>
        <span className="shrink-0 text-xs font-medium" style={{ color: styles.iconColor }}>
          {styles.label}
        </span>
      </div>
      {error && (
        <p className="mt-2.5 border-t pt-2 text-xs leading-relaxed" style={{ borderColor: "var(--bear-border)", color: "var(--bear)" }}>
          {error}
        </p>
      )}
    </div>
  );
}

export function ResearchProgressPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [statusData, setStatusData] = useState<ResearchStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [pollWarning, setPollWarning] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const timerRef = useRef<number | null>(null);

  const fetchStatus = useCallback(async () => {
    if (!id) return;
    try {
      const res = await api.getResearchStatus(id);
      setStatusData(res);
      setFatalError(null);
      setPollWarning(null);
      if (isTerminalStatus(res.status) && timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not check research status.";
      if (!statusData) setFatalError(msg);
      else setPollWarning(`Temporary connection issue: ${msg} Retrying automatically.`);
    } finally {
      setLoading(false);
    }
  }, [id, statusData]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await api.getResearchStatus(id);
        if (cancelled) return;
        setStatusData(res);
        setFatalError(null);
        setPollWarning(null);
        setLoading(false);
        if (isTerminalStatus(res.status) && timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : "Could not reach backend.";
        setStatusData((prev) => {
          if (!prev) setFatalError(msg);
          else setPollWarning(`Connection interrupted: ${msg}`);
          return prev;
        });
        setLoading(false);
      }
    };

    void poll();
    timerRef.current = window.setInterval(() => {
      void poll();
    }, 3000);

    return () => {
      cancelled = true;
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [id]);

  // Live elapsed counter while running
  useEffect(() => {
    if (!statusData || isTerminalStatus(statusData.status)) return;
    const anchor = new Date(statusData.startedAt ?? statusData.createdAt).getTime();
    const tick = () => setElapsedMs(Math.max(0, Date.now() - anchor));
    tick();
    const iv = window.setInterval(tick, 1000);
    return () => window.clearInterval(iv);
  }, [statusData]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="font-display text-2xl font-semibold">Loading research workflow…</h1>
        <SkeletonRows rows={5} />
      </div>
    );
  }

  if (fatalError || !statusData) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <ErrorState
          title="Could not load research progress"
          message={fatalError ?? "Research record was not found."}
          onRetry={() => void fetchStatus()}
        />
        <Link to="/" className="inline-block text-sm font-medium underline" style={{ color: "var(--accent-primary)" }}>
          Back to dashboard
        </Link>
      </div>
    );
  }

  const terminal = isTerminalStatus(statusData.status);
  const errorFor = (node: NodeName) => statusData.workflowErrors?.find((e) => e.node === node)?.message;

  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <div className="flex flex-col gap-3 border-b pb-5 sm:flex-row sm:items-end sm:justify-between" style={{ borderColor: "var(--border-subtle)" }}>
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-2xl font-semibold tracking-tight tabular-nums" style={{ color: "var(--text-primary)" }}>
              {statusData.symbol}
            </h1>
            <StatusBadge status={statusData.status} />
          </div>
          <p className="mt-1.5 text-sm tabular-nums" style={{ color: "var(--text-secondary)" }}>
            Started {formatDateTime(statusData.startedAt ?? statusData.createdAt)} ·{" "}
            {terminal
              ? `Finished in ${formatDuration(statusData.durationMs)}`
              : `Elapsed ${formatDuration(elapsedMs)}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {terminal ? (
            <Button variant="primary" onClick={() => navigate(`/research/${statusData.id}`)}>
              Open research report
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => void fetchStatus()}>
              Refresh status
            </Button>
          )}
        </div>
      </div>

      {pollWarning && (
        <div
          role="status"
          className="rounded-[var(--radius-md)] border px-4 py-3 text-xs"
          style={{ backgroundColor: "var(--warn-bg)", borderColor: "var(--warn-border)", color: "var(--warn)" }}
        >
          {pollWarning}
        </div>
      )}

      {/* Visual 4-agent workflow */}
      <section aria-label="Multi-agent workflow stages" className="space-y-3">
        <StageCard
          title="Data collection"
          subtitle="Retrieving company profile, stock history, financial statements, filings, and recent news."
          status={deriveNodeStatus(statusData, "collect_data")}
          error={errorFor("collect_data")}
        />

        <StageCard
          title="1. Research Agent"
          subtitle="Organizes verified financial data, historical trends, and recent developments into neutral findings."
          status={deriveNodeStatus(statusData, "research_agent")}
          error={errorFor("research_agent")}
        />

        {/* Parallel Bull & Bear stage */}
        <div>
          <p className="mb-2 text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            2. Parallel debate stage
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <StageCard
              title="Bull Agent"
              subtitle="Builds the strongest evidence-backed growth and competitive-advantage thesis."
              status={deriveNodeStatus(statusData, "bull_agent")}
              error={errorFor("bull_agent")}
            />
            <StageCard
              title="Bear Agent"
              subtitle="Examines financial weaknesses, competitive threats, and downside risks."
              status={deriveNodeStatus(statusData, "bear_agent")}
              error={errorFor("bear_agent")}
            />
          </div>
        </div>

        <StageCard
          title="3. Arbiter Agent"
          subtitle="Independently weighs Bull and Bear arguments against retrieved facts to issue a balanced verdict."
          status={deriveNodeStatus(statusData, "arbiter_agent")}
          error={errorFor("arbiter_agent")}
        />

        <StageCard
          title="Final report assembly"
          subtitle="Separates retrieved financial facts from AI interpretation and persists the report to MongoDB."
          status={deriveNodeStatus(statusData, "final_report")}
          error={errorFor("final_report")}
        />
      </section>

      {terminal && statusData.status === "failed" && (
        <ErrorState
          title="Research workflow failed"
          message={statusData.error ?? "One or more required stages failed. Open the report to inspect partial diagnostics."}
        />
      )}

      {terminal && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5" style={{ borderColor: "var(--border-subtle)" }}>
          <Link to="/new" className="text-sm font-medium underline-offset-4 hover:underline" style={{ color: "var(--text-secondary)" }}>
            Start another analysis
          </Link>
          <Button variant="primary" size="lg" onClick={() => navigate(`/research/${statusData.id}`)}>
            View full research report
          </Button>
        </div>
      )}
    </div>
  );
}

