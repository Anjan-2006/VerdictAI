import type { RequestHandler } from "express";
import type { ZodType } from "zod";

type Source = "body" | "params" | "query";

/**
 * Validates `req[source]` against a Zod schema. Parsed (coerced/trimmed) values
 * are stored on `res.locals.validated[source]` so controllers get typed data.
 * Express 5 makes `req.query` read-only, hence res.locals.
 */
export function validate(schema: ZodType, source: Source = "body"): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) return next(result.error);
    res.locals.validated = { ...(res.locals.validated ?? {}), [source]: result.data };
    next();
  };
}

