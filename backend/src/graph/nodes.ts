import { arbiterAgent, bearAgent, bullAgent, researchAgent } from "../agents";
import type { Agent, AgentRunMeta } from "../agents/base.agent";
import { getModelForAgent, type AgentRoleKey } from "../config/groq";
import type { ArbiterAnalysis, BearAnalysis, BullAnalysis, ResearchFindings } from "../schemas/agent.schema";
import type { ArbiterAgentInput, DebateAgentInput, ResearchAgentInput } from "../schemas/agentInput.schema";
import { buildResearchContext } from "../services/company.service";
import { buildFinalReport } from "../services/report.service";
import type { ResearchContext } from "../types/financial.types";
import { LlmOutputError } from "../utils/llm";
import { logger } from "../utils/logger";
import { buildCompactFactSheet, buildDataGapsNote, buildFactSheet, buildNewsDigest, buildSourceCatalog } from "../utils/promptContext";
import type { GraphError, NodeName, PromptContext, ResearchStateType, ResearchStateUpdate } from "./state";

/**
 * Graph node implementations. Every node catches its own errors and records them in
 * `state.errors` instead of throwing, so one failing agent never crashes the workflow.
 * Dependencies are injectable to allow testing the orchestration in isolation.
 */

export interface GraphDependencies {
  buildContext: (symbol: string, question: string) => Promise<ResearchContext>;
  researchAgent: Pick<Agent<ResearchAgentInput, ResearchFindings>, "run">;
  bullAgent: Pick<Agent<DebateAgentInput, BullAnalysis>, "run">;
  bearAgent: Pick<Agent<DebateAgentInput, BearAnalysis>, "run">;
  arbiterAgent: Pick<Agent<ArbiterAgentInput, ArbiterAnalysis>, "run">;
}

export const defaultDependencies: GraphDependencies = {
  buildContext: buildResearchContext,
  researchAgent,
  bullAgent,
  bearAgent,
  arbiterAgent,
};

function toGraphError(node: NodeName, err: unknown, recoverable: boolean): GraphError {
  let message = err instanceof Error ? err.message : String(err);
  if (err instanceof LlmOutputError) {
    message = `${message}. Last attempt: ${err.attempts[err.attempts.length - 1]?.slice(0, 300) ?? "n/a"}`;
  }
  logger.error({ node, err: message }, "Graph node failed");
  return { node, message, recoverable, at: new Date().toISOString() };
}

function failedAgentMeta(agentName: string, roleKey: AgentRoleKey, err: unknown, status: "failed" | "skipped" = "failed"): AgentRunMeta {
  const errorMsg = err instanceof Error ? err.message : String(err);
  if (err instanceof LlmOutputError && err.meta) {
    return {
      agent: agentName,
      model: err.meta.model,
      method: "failed",
      status,
      durationMs: err.meta.durationMs,
      retryCount: err.meta.retryCount,
      tokenUsage: err.meta.tokenUsage,
      removedCitations: [],
      error: errorMsg,
      completedAt: new Date().toISOString(),
    };
  }
  return {
    agent: agentName,
    model: getModelForAgent(roleKey),
    method: status,
    status,
    durationMs: 0,
    retryCount: 0,
    tokenUsage: null,
    removedCitations: [],
    error: errorMsg,
    completedAt: new Date().toISOString(),
  };
}

function requirePromptContext(state: ResearchStateType): PromptContext {
  if (!state.promptContext) throw new Error("Prompt context missing - data collection did not complete");
  return state.promptContext;
}

export function createNodes(deps: GraphDependencies = defaultDependencies) {
  /** 1. Collect multi-provider financial data + Tavily research and pre-render compact prompt blocks. */
  async function collectData(state: ResearchStateType): Promise<ResearchStateUpdate> {
    try {
      const ctx = await deps.buildContext(state.symbol, state.researchQuestion);
      // Keep the top 12 web articles in the prompt catalog so validSourceIds matches what agents see.
      const finSources = ctx.sources.filter((s) => s.type === "financial_data");
      const topWebIds = new Set(
        [...ctx.webResearch.results]
          .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
          .slice(0, 12)
          .map((r) => r.id),
      );
      const promptSources = [...finSources, ...ctx.sources.filter((s) => s.type === "web" && topWebIds.has(s.id))];

      const promptContext: PromptContext = {
        factSheet: buildFactSheet(ctx),
        compactFactSheet: buildCompactFactSheet(ctx),
        newsDigestFull: buildNewsDigest(ctx.webResearch.results, 220, 12),
        newsDigestShort: buildNewsDigest(ctx.webResearch.results, 160, 8),
        sourceCatalog: buildSourceCatalog(promptSources, 12),
        dataGaps: buildDataGapsNote(ctx),
        validSourceIds: promptSources.map((s) => s.id),
      };
      return {
        companyProfile: ctx.companyProfile,
        financialData: ctx.financialData,
        stockData: ctx.stockData,
        webResearch: ctx.webResearch,
        sources: ctx.sources,
        dataAvailability: ctx.dataAvailability,
        dataWarnings: ctx.warnings,
        promptContext,
        nodeStatus: { collect_data: "completed" },
        executionStatus: "researching",
      };
    } catch (err) {
      return {
        errors: [toGraphError("collect_data", err, false)],
        nodeStatus: { collect_data: "failed", research_agent: "skipped", bull_agent: "skipped", bear_agent: "skipped", arbiter_agent: "skipped" },
        executionStatus: "finalizing",
      };
    }
  }

  /** 2. Research Agent - organizes the facts into structured findings. */
  async function runResearch(state: ResearchStateType): Promise<ResearchStateUpdate> {
    try {
      const pc = requirePromptContext(state);
      const { output, meta } = await deps.researchAgent.run({
        symbol: state.symbol,
        researchQuestion: state.researchQuestion,
        factSheet: pc.factSheet,
        newsDigest: pc.newsDigestFull,
        dataGaps: pc.dataGaps,
        sourceCatalog: pc.sourceCatalog,
        validSourceIds: pc.validSourceIds,
      });
      return { researchFindings: output, agentMeta: { [meta.agent]: meta }, nodeStatus: { research_agent: "completed" }, executionStatus: "debating" };
    } catch (err) {
      return {
        errors: [toGraphError("research_agent", err, true)],
        agentMeta: { research_findings: failedAgentMeta("research_findings", "research", err) },
        nodeStatus: { research_agent: "failed" },
        executionStatus: "debating",
      };
    }
  }

  const debateInput = (state: ResearchStateType): DebateAgentInput => {
    const pc = requirePromptContext(state);
    return {
      symbol: state.symbol,
      researchQuestion: state.researchQuestion,
      // Use compact fact sheet when Research Agent succeeded to avoid duplicating multi-year raw tables.
      factSheet: state.researchFindings ? pc.compactFactSheet : pc.factSheet,
      newsDigest: pc.newsDigestShort,
      sourceCatalog: pc.sourceCatalog,
      validSourceIds: pc.validSourceIds,
      researchFindings: state.researchFindings,
    };
  };

  /** 3a. Bull Agent (parallel branch with Bear; concurrency throttled by LLM semaphore). */
  async function runBull(state: ResearchStateType): Promise<ResearchStateUpdate> {
    try {
      const { output, meta } = await deps.bullAgent.run(debateInput(state));
      return { bullAnalysis: output, agentMeta: { [meta.agent]: meta }, nodeStatus: { bull_agent: "completed" } };
    } catch (err) {
      return {
        errors: [toGraphError("bull_agent", err, true)],
        agentMeta: { bull_analysis: failedAgentMeta("bull_analysis", "bull", err) },
        nodeStatus: { bull_agent: "failed" },
      };
    }
  }

  /** 3b. Bear Agent (parallel branch with Bull; concurrency throttled by LLM semaphore). */
  async function runBear(state: ResearchStateType): Promise<ResearchStateUpdate> {
    try {
      const { output, meta } = await deps.bearAgent.run(debateInput(state));
      return { bearAnalysis: output, agentMeta: { [meta.agent]: meta }, nodeStatus: { bear_agent: "completed" } };
    } catch (err) {
      return {
        errors: [toGraphError("bear_agent", err, true)],
        agentMeta: { bear_analysis: failedAgentMeta("bear_analysis", "bear", err) },
        nodeStatus: { bear_agent: "failed" },
      };
    }
  }

  /**
   * 4. Arbiter Agent - executes ONLY after BOTH Bull and Bear succeeded.
   * Never generates a misleading balanced conclusion when either side is missing.
   */
  async function runArbiter(state: ResearchStateType): Promise<ResearchStateUpdate> {
    if (!state.bullAnalysis || !state.bearAnalysis) {
      const missing = [!state.bullAnalysis ? "Bull Agent" : null, !state.bearAnalysis ? "Bear Agent" : null]
        .filter(Boolean)
        .join(" and ");
      const reason = `Skipped: Arbiter requires both Bull and Bear analyses (missing ${missing})`;
      return {
        errors: [toGraphError("arbiter_agent", new Error(reason), true)],
        agentMeta: { arbiter_analysis: failedAgentMeta("arbiter_analysis", "arbiter", new Error(reason), "skipped") },
        nodeStatus: { arbiter_agent: "skipped" },
        executionStatus: "finalizing",
      };
    }
    try {
      const pc = requirePromptContext(state);
      const { output, meta } = await deps.arbiterAgent.run({
        symbol: state.symbol,
        researchQuestion: state.researchQuestion,
        factSheet: pc.compactFactSheet,
        sourceCatalog: pc.sourceCatalog,
        validSourceIds: pc.validSourceIds,
        researchFindings: state.researchFindings,
        bullAnalysis: state.bullAnalysis,
        bearAnalysis: state.bearAnalysis,
      });
      return { arbiterAnalysis: output, agentMeta: { [meta.agent]: meta }, nodeStatus: { arbiter_agent: "completed" }, executionStatus: "finalizing" };
    } catch (err) {
      return {
        errors: [toGraphError("arbiter_agent", err, true)],
        agentMeta: { arbiter_analysis: failedAgentMeta("arbiter_analysis", "arbiter", err) },
        nodeStatus: { arbiter_agent: "failed" },
        executionStatus: "finalizing",
      };
    }
  }

  /** 5. Assemble the final report (deterministic, never throws on missing parts). */
  async function finalizeReport(state: ResearchStateType): Promise<ResearchStateUpdate> {
    const finalReport = buildFinalReport(state);
    return { finalReport, nodeStatus: { final_report: "completed" }, executionStatus: finalReport.status };
  }

  /** Conditional edge after data collection: without a company profile there is nothing to analyze. */
  function routeAfterCollection(state: ResearchStateType): "research_agent" | "final_report" {
    return state.companyProfile?.data && state.promptContext ? "research_agent" : "final_report";
  }

  return { collectData, runResearch, runBull, runBear, runArbiter, finalizeReport, routeAfterCollection };
}
