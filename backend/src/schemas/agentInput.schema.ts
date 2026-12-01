import { z } from "zod";
import { bearAnalysisSchema, bullAnalysisSchema, researchFindingsSchema } from "./agent.schema";

/**
 * Zod schemas for agent INPUTS. Each agent validates its input before calling the LLM,
 * which catches wiring mistakes in the graph early with a clear error.
 */

const base = {
  symbol: z.string().min(1),
  researchQuestion: z.string().min(1),
  factSheet: z.string().min(2).describe("Compact JSON of retrieved financial facts"),
  sourceCatalog: z.string(),
  validSourceIds: z.array(z.string()),
};

export const researchAgentInputSchema = z.object({
  ...base,
  newsDigest: z.string(),
  dataGaps: z.string(),
});
export type ResearchAgentInput = z.infer<typeof researchAgentInputSchema>;

/** Bull and Bear share the same input contract. */
export const debateAgentInputSchema = z.object({
  ...base,
  newsDigest: z.string(),
  researchFindings: researchFindingsSchema.nullable().describe("Null when the Research Agent failed"),
});
export type DebateAgentInput = z.infer<typeof debateAgentInputSchema>;

export const arbiterAgentInputSchema = z.object({
  ...base,
  researchFindings: researchFindingsSchema.nullable(),
  bullAnalysis: bullAnalysisSchema,
  bearAnalysis: bearAnalysisSchema,
});
export type ArbiterAgentInput = z.infer<typeof arbiterAgentInputSchema>;

