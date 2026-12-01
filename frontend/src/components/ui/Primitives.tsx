import type { ButtonHTMLAttributes, ReactNode } from "react";
import { AlertCircle, CheckCircle2, Clock, Loader2, MinusCircle, TrendingDown, TrendingUp } from "lucide-react";
import type { OverallStance, ResearchStatus } from "../../types/api";
import { stanceLabel, statusLabel } from "../../utils/format";

type ButtonVariant = "primary" | "secondary" | "ghost";
type ButtonSize = "sm" | "md" | "lg";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className = "",
  children,
  ...rest
}: ButtonProps) {
  const sizeClass =
    size === "sm" ? "px-3 py-1.5 text-xs" : size === "lg" ? "px-5 py-2.5 text-sm" : "px-4 py-2 text-sm";

  const style: React.CSSProperties =
    variant === "primary"
      ? { backgroundColor: "var(--accent-primary)", color: "var(--accent-on-primary)", borderColor: "var(--accent-primary)" }
      : variant === "secondary"
        ? { backgroundColor: "var(--bg-surface)", color: "var(--text-primary)", borderColor: "var(--border-strong)" }
        : { backgroundColor: "transparent", color: "var(--text-secondary)", borderColor: "transparent" };

  return (
    <button
      type="button"
      disabled={disabled || loading}
      style={style}
      className={`inline-flex items-center justify-center gap-2 rounded-[var(--radius-md)] border font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 ${sizeClass} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function StatusBadge({ status }: { status: ResearchStatus }) {
  const isDone = status === "completed";
  const isPartial = status === "completed_with_errors";
  const isFailed = status === "failed";
  const isRunning = !isDone && !isPartial && !isFailed && status !== "pending";

  const palette = isDone
    ? { bg: "var(--bull-bg)", color: "var(--bull)", border: "var(--bull-border)" }
    : isPartial
      ? { bg: "var(--warn-bg)", color: "var(--warn)", border: "var(--warn-border)" }
      : isFailed
        ? { bg: "var(--bear-bg)", color: "var(--bear)", border: "var(--bear-border)" }
        : { bg: "var(--info-bg)", color: "var(--info)", border: "var(--info-border)" };

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs font-medium whitespace-nowrap"
      style={{ backgroundColor: palette.bg, color: palette.color, borderColor: palette.border }}
    >
      {isDone && <CheckCircle2 className="h-3 w-3" />}
      {isPartial && <AlertCircle className="h-3 w-3" />}
      {isFailed && <AlertCircle className="h-3 w-3" />}
      {isRunning && <Loader2 className="h-3 w-3 animate-spin" />}
      {status === "pending" && <Clock className="h-3 w-3" />}
      {statusLabel(status)}
    </span>
  );
}

export function StanceBadge({ stance }: { stance: OverallStance | null | undefined }) {
  if (!stance) {
    return (
      <span className="text-xs" style={{ color: "var(--text-muted)" }}>
        —
      </span>
    );
  }
  const isPos = stance === "positive" || stance === "cautiously_positive";
  const isNeg = stance === "negative" || stance === "cautiously_negative";

  const palette = isPos
    ? { bg: "var(--bull-bg)", color: "var(--bull)", border: "var(--bull-border)" }
    : isNeg
      ? { bg: "var(--bear-bg)", color: "var(--bear)", border: "var(--bear-border)" }
      : { bg: "var(--bg-subtle)", color: "var(--text-secondary)", border: "var(--border-subtle)" };

  return (
    <span
      className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs font-medium whitespace-nowrap"
      style={{ backgroundColor: palette.bg, color: palette.color, borderColor: palette.border }}
    >
      {isPos && <TrendingUp className="h-3 w-3" />}
      {isNeg && <TrendingDown className="h-3 w-3" />}
      {!isPos && !isNeg && <MinusCircle className="h-3 w-3" />}
      {stanceLabel(stance)}
    </span>
  );
}

export function ErrorState({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="rounded-[var(--radius-md)] border p-6"
      style={{ backgroundColor: "var(--bear-bg)", borderColor: "var(--bear-border)" }}
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--bear)" }} />
        <div className="space-y-1.5">
          <h2 className="text-sm font-semibold" style={{ color: "var(--bear)" }}>
            {title}
          </h2>
          <p className="text-sm leading-relaxed" style={{ color: "var(--text-primary)" }}>
            {message}
          </p>
          {onRetry && (
            <div className="pt-2">
              <Button variant="secondary" size="sm" onClick={onRetry}>
                Try again
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div
      role="status"
      className="rounded-[var(--radius-md)] border border-dashed px-6 py-12 text-center"
      style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
    >
      <h2 className="font-display text-base font-semibold" style={{ color: "var(--text-primary)" }}>
        {title}
      </h2>
      <p className="mx-auto mt-1.5 max-w-md text-sm" style={{ color: "var(--text-secondary)" }}>
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2.5" role="status" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-14 w-full animate-pulse rounded-[var(--radius-md)] border"
          style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}
        />
      ))}
    </div>
  );
}

