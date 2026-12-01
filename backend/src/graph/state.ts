import { Annotation } from "@langchain/langgraph";
import type { AgentRunMeta } from "../agents/base.agent";
import type { ArbiterAnalysis, BearAnalysis, BullAnalysis, ResearchFindings } from "../schemas/agent.schema";
import type { CompanyProfile, DataResult, DataStatus, FinancialData, SourceReference, StockData, WebResearch } from "../types/financial.types";
import type { FinalReport } from "../types/report.types";

/**
 * Shared, typed LangGraph state passed between all nodes.
 *
 * Channels written by the parallel Bull/Bear branch in the same super-step
 * (nodeStatus, agentMeta, errors, executionStatus) MUST have reducers; plain
 * last-value channels would raise an InvalidUpdateError on concurrent writes.
 */

export const NODE_NAMES = ["collect_data", "research_agent", "bull_agent", "bear_agent", "arbiter_agent", "final_report"] as const;
export type NodeName = (typeof NODE_NAMES)[number];

export type NodeRunStatus = "pending" | "running" | "completed" | "failed" | "skipped";

export type ExecutionStatus =
  | "pending"
  | "running"
  | "collecting_data"
  | "researching"
  | "debating"
  | "arbitrating"
  | "finalizing"
  | "completed"
  | "completed_with_errors"
  | "failed";

export interface GraphError {
  node: NodeName;
  message: string;
  recoverable: boolean;
  at: string;
}

/** Pre-rendered prompt blocks, computed once after data collection. */
export interface PromptContext {
  factSheet: string;
  compactFactSheet: string;
  newsDigestFull: string;
  newsDigestShort: string;
  sourceCatalog: string;
  dataGaps: string;
  validSourceIds: string[];
}

const lastValue = <T>(initial: T) =>
  Annotation<T>({
    reducer: (_prev: T, next: T) => next,
    default: () => initial,
  });

export const ResearchState = Annotation.Root({
  // ---- request
  symbol: Annotation<string>,
  researchQuestion: Annotation<string>,

  // ---- retrieved data (facts)
  companyProfile: lastValue<DataResult<CompanyProfile> | null>(null),
  financialData: lastValue<FinancialData | null>(null),
  stockData: lastValue<StockData | null>(null),
  webResearch: lastValue<WebResearch | null>(null),
  sources: lastValue<SourceReference[]>([]),
  dataAvailability: lastValue<Record<string, DataStatus>>({}),
  dataWarnings: lastValue<string[]>([]),
  promptContext: lastValue<PromptContext | null>(null),

  // ---- agent outputs (AI interpretation)
  researchFindings: lastValue<ResearchFindings | null>(null),
  bullAnalysis: lastValue<BullAnalysis | null>(null),
  bearAnalysis: lastValue<BearAnalysis | null>(null),
  arbiterAnalysis: lastValue<ArbiterAnalysis | null>(null),
  agentMeta: Annotation<Record<string, AgentRunMeta>>({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: () => ({}),
  }),

  // ---- output + bookkeeping
  finalReport: lastValue<FinalReport | null>(null),
  executionStatus: lastValue<ExecutionStatus>("pending"),
  nodeStatus: Annotation<Partial<Record<NodeName, NodeRunStatus>>>({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: () => ({}),
  }),
  errors: Annotation<GraphError[]>({
    reducer: (prev, next) => prev.concat(next),
    default: () => [],
  }),
});

export type ResearchStateType = typeof ResearchState.State;
/** What a node returns: any subset of the state (reducers merge it). */
export type ResearchStateUpdate = Partial<ResearchStateType>;
