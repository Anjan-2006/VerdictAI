import { z } from "zod";

/**
 * Zod schemas for REST request validation.
 */

export const DEFAULT_RESEARCH_QUESTION =
  "What is the overall investment profile of this company, including its growth prospects, financial health and major risks?";

export const symbolSchema = z
  .string({ error: "symbol is required" })
  .trim()
  .min(1, "symbol is required")
  .max(20, "symbol is too long")
  .transform((s) => s.toUpperCase())
  .refine((s) => /^[A-Z0-9][A-Z0-9.\-^]{0,19}$/.test(s), {
    message: "symbol must be a ticker such as NVDA, BRK.B or RELIANCE.NS (letters, digits, '.', '-')",
  });

export const startResearchBodySchema = z.object({
  symbol: symbolSchema,
  question: z
    .string()
    .trim()
    .min(5, "question must be at least 5 characters")
    .max(500, "question must be at most 500 characters")
    .optional()
    .transform((q) => q ?? DEFAULT_RESEARCH_QUESTION),
  /** When true the API returns 202 immediately and runs the workflow in the background. */
  async: z.boolean().optional().default(false),
});
export type StartResearchBody = z.infer<typeof startResearchBodySchema>;

export const researchIdParamSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{24}$/i, "id must be a valid 24-character MongoDB ObjectId"),
});

export const symbolParamSchema = z.object({ symbol: symbolSchema });

export const RESEARCH_STATUSES = [
  "pending",
  "running",
  "collecting_data",
  "researching",
  "debating",
  "arbitrating",
  "finalizing",
  "completed",
  "completed_with_errors",
  "failed",
] as const;

export const listResearchQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  symbol: symbolSchema.optional(),
  status: z.enum(RESEARCH_STATUSES).optional(),
});
export type ListResearchQuery = z.infer<typeof listResearchQuerySchema>;

export const chatReportBodySchema = z
  .object({
    message: z
      .string({ error: "message is required" })
      .trim()
      .min(2, "message must be at least 2 characters")
      .max(1000, "message must be at most 1000 characters"),
    history: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          content: z.string().trim().min(1).max(4000),
        }),
      )
      .max(20)
      .optional()
      .default([]),
  })
  .strict();
export type ChatReportBody = z.infer<typeof chatReportBodySchema>;

