import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import mongoose from "mongoose";
import { AppError, ProviderError } from "../utils/errors";
import { logger } from "../utils/logger";
import { isProduction } from "../config/env";

/** 404 for unknown routes. */
export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(AppError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
};

/**
 * Centralized error handler. Every error leaves the API in the same envelope:
 * { success: false, error: { code, message, details? } }
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let status = 500;
  let code = "INTERNAL_ERROR";
  let message = "An unexpected error occurred";
  let details: unknown;

  if (err instanceof AppError) {
    status = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err instanceof ZodError) {
    status = 400;
    code = "VALIDATION_ERROR";
    message = "Request validation failed";
    details = err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
  } else if (err instanceof ProviderError) {
    status = err.kind === "not_found" ? 404 : err.kind === "rate_limit" ? 429 : 502;
    code = `PROVIDER_${err.kind.toUpperCase()}`;
    message = `${err.provider.toUpperCase()}: ${err.message}`;
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    code = "INVALID_ID";
    message = `Invalid value for ${err.path}`;
  } else if (err instanceof SyntaxError && "body" in err) {
    status = 400;
    code = "INVALID_JSON";
    message = "Malformed JSON body";
  }

  const logPayload = { code, status, path: req.originalUrl, err: err instanceof Error ? err.message : err };
  if (status >= 500) logger.error({ ...logPayload, stack: err instanceof Error ? err.stack : undefined }, "Request failed");
  else logger.debug(logPayload, "Request rejected"); // 4xx are already logged by pino-http

  res.status(status).json({
    success: false,
    error: {
      code,
      message: status >= 500 && isProduction && code === "INTERNAL_ERROR" ? "An unexpected error occurred" : message,
      ...(details !== undefined ? { details } : {}),
    },
  });
};
