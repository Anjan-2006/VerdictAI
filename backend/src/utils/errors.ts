/**
 * Operational error with an HTTP status code and machine-readable code.
 * Thrown by services/controllers and translated to JSON by the error middleware.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, statusCode = 500, code = "INTERNAL_ERROR", details?: unknown) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static badRequest(message: string, details?: unknown) {
    return new AppError(message, 400, "BAD_REQUEST", details);
  }
  static notFound(message: string) {
    return new AppError(message, 404, "NOT_FOUND");
  }
  static upstream(message: string, details?: unknown) {
    return new AppError(message, 502, "UPSTREAM_ERROR", details);
  }
  static unavailable(message: string) {
    return new AppError(message, 503, "SERVICE_UNAVAILABLE");
  }
}

/**
 * Error raised by an external provider (FMP, Tavily, Groq).
 * `kind` lets callers decide whether data should be marked "unavailable"
 * (e.g. subscription restriction) versus treated as a hard failure.
 */
export type ProviderErrorKind =
  | "auth"
  | "subscription"
  | "rate_limit"
  | "not_found"
  | "timeout"
  | "network"
  | "bad_response"
  | "unknown";

export class ProviderError extends Error {
  constructor(
    public readonly provider: "fmp" | "tavily" | "groq" | "yfinance" | "eodhd",
    public readonly kind: ProviderErrorKind,
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return "Unknown error";
  }
}

