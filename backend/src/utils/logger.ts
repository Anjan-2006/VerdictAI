import pino from "pino";
import { env, isProduction } from "../config/env";

/**
 * Application-wide structured logger.
 * - Pretty output in development, JSON in production.
 * - Common secret-bearing fields are redacted defensively.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      "apikey",
      "api_key",
      "apiKey",
      "*.apikey",
      "*.api_key",
      "*.apiKey",
      "req.headers.authorization",
      "headers.authorization",
      "config.headers.Authorization",
    ],
    censor: "[REDACTED]",
  },
  ...(isProduction || env.NODE_ENV === "test"
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true, translateTime: "SYS:HH:MM:ss", ignore: "pid,hostname" },
        },
      }),
});

/** Removes `apikey=...` or `api_token=...` query parameters from URLs before they are logged. */
export function scrubUrl(url: string): string {
  return url.replace(/((?:api_?key|api_?token)=)[^&]+/gi, "$1[REDACTED]");
}

