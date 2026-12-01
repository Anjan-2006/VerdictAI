import type { ZodType } from "zod";
import { getModelForAgent, type AgentRoleKey } from "../config/groq";
import { sanitizeCitations } from "../utils/citations";
import { invokeStructured, type TokenUsage } from "../utils/llm";
import { logger } from "../utils/logger";

/**
 * Small factory shared by all agents. An agent is a pure function:
 *   validated input  ->  prompt  ->  Groq (structured output)  ->  Zod-validated output
 * Each concrete agent supplies its own roleKey, schemas and prompt.
 */

export interface AgentDefinition<I extends { validSourceIds: string[] }, O> {
  name: string;
  roleKey: AgentRoleKey;
  role: string;
  inputSchema: ZodType<I>;
  outputSchema: ZodType<O>;
  systemPrompt: string;
  buildUserPrompt: (input: I) => string;
  temperature?: number;
  maxTokens?: number;
}

export interface AgentRunMeta {
  agent: string;
  model: string;
  method: string;
  status: "completed" | "failed" | "skipped";
  durationMs: number;
  retryCount: number;
  tokenUsage: TokenUsage | null;
  removedCitations: string[];
  error?: string;
  completedAt: string;
}

export interface AgentRunResult<O> {
  output: O;
  meta: AgentRunMeta;
}

export interface Agent<I extends { validSourceIds: string[] }, O> extends AgentDefinition<I, O> {
  run: (input: I) => Promise<AgentRunResult<O>>;
}

export function createAgent<I extends { validSourceIds: string[] }, O>(def: AgentDefinition<I, O>): Agent<I, O> {
  return {
    ...def,
    async run(rawInput: I): Promise<AgentRunResult<O>> {
      const input = def.inputSchema.parse(rawInput);
      const model = getModelForAgent(def.roleKey);
      logger.info({ agent: def.name, model }, "Agent started");

      const result = await invokeStructured<O>({
        name: def.name,
        model,
        schema: def.outputSchema,
        systemPrompt: def.systemPrompt,
        userPrompt: def.buildUserPrompt(input),
        temperature: def.temperature,
        maxTokens: def.maxTokens,
      });

      const { value, removed } = sanitizeCitations(result.data, new Set(input.validSourceIds));
      if (removed.length) {
        logger.warn({ agent: def.name, model: result.model, removed }, "Removed citations not present in the source catalog");
      }
      logger.info(
        {
          agent: def.name,
          model: result.model,
          method: result.method,
          durationMs: result.durationMs,
          retryCount: result.retryCount,
          totalTokens: result.tokenUsage?.totalTokens ?? null,
        },
        "Agent completed",
      );

      return {
        output: value,
        meta: {
          agent: def.name,
          model: result.model,
          method: result.method,
          status: "completed",
          durationMs: result.durationMs,
          retryCount: result.retryCount,
          tokenUsage: result.tokenUsage,
          removedCitations: removed,
          completedAt: new Date().toISOString(),
        },
      };
    },
  };
}
