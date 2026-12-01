import type { OverallStance, ResearchStatus } from "../types/api";

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  INR: "₹",
  JPY: "¥",
  EUR: "€",
  GBP: "£",
};

export function currencySymbol(code: string | null | undefined): string {
  if (!code) return "";
  return CURRENCY_SYMBOLS[code.toUpperCase()] ?? `${code.toUpperCase()} `;
}

/**
 * Formats large financial figures cleanly with currency awareness.
 * Never invents values: null/undefined always renders "Unavailable".
 */
export function formatCurrencyCompact(value: number | null | undefined, currency?: string | null): string {
  if (value == null || !Number.isFinite(value)) return "Unavailable";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const sym = currencySymbol(currency);

  // Use Indian crore scale for INR when >= 1 crore (1e7) for institutional readability
  if (currency?.toUpperCase() === "INR" && abs >= 1e7) {
    const crores = abs / 1e7;
    return `${sign}${sym}${crores.toLocaleString("en-IN", { maximumFractionDigits: crores >= 100 ? 0 : 1 })} Cr`;
  }

  if (abs >= 1e12) return `${sign}${sym}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${sym}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${sym}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(1)}K`;
  return `${sign}${sym}${abs.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export function formatPrice(value: number | null | undefined, currency?: string | null): string {
  if (value == null || !Number.isFinite(value)) return "Unavailable";
  const sym = currencySymbol(currency);
  return `${sym}${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "Unavailable";
  return `${(value * 100).toFixed(digits)}%`;
}

export function formatRatio(value: number | null | undefined, suffix = "x"): string {
  if (value == null || !Number.isFinite(value)) return "Unavailable";
  return `${value.toFixed(2)}${suffix}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const secs = Math.round(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s`;
}

export function stanceLabel(stance: OverallStance | null | undefined): string {
  switch (stance) {
    case "positive":
      return "Positive";
    case "cautiously_positive":
      return "Cautiously positive";
    case "neutral":
      return "Neutral";
    case "cautiously_negative":
      return "Cautiously negative";
    case "negative":
      return "Negative";
    case "insufficient_data":
      return "Insufficient data";
    default:
      return "Pending";
  }
}

export function statusLabel(status: ResearchStatus): string {
  switch (status) {
    case "pending":
      return "Queued";
    case "running":
      return "Running";
    case "collecting_data":
      return "Collecting data";
    case "researching":
      return "Researching";
    case "debating":
      return "Bull & Bear analysis";
    case "arbitrating":
      return "Arbiter review";
    case "finalizing":
      return "Finalizing report";
    case "completed":
      return "Completed";
    case "completed_with_errors":
      return "Partial report";
    case "failed":
      return "Failed";
  }
}

export function isTerminalStatus(status: ResearchStatus): boolean {
  return status === "completed" || status === "completed_with_errors" || status === "failed";
}

