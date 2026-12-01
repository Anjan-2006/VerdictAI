import { END, START, StateGraph } from "@langchain/langgraph";
import { logger } from "../utils/logger";
import { createNodes, defaultDependencies, type GraphDependencies } from "./nodes";
import { ResearchState, type NodeName, type ResearchStateType, type ResearchStateUpdate } from "./state";

/**
 * VerdictAI multi-agent workflow:
 *
 *   START -> collect_data --(no company data)--------------------------> final_report -> END
 *                 |
 *                 v
 *           research_agent
 *             /        \
 *       bull_agent   bear_agent     (parallel, same super-step)
 *             \        /
 *           arbiter_agent           (waits for BOTH branches)
 *                 |
 *            final_report -> END
 */
export function createResearchGraph(deps: GraphDependencies = defaultDependencies) {
  const n = createNodes(deps);

  return new StateGraph(ResearchState)
    .addNode("collect_data", n.collectData)
    .addNode("research_agent", n.runResearch)
    .addNode("bull_agent", n.runBull)
    .addNode("bear_agent", n.runBear)
    .addNode("arbiter_agent", n.runArbiter)
    .addNode("final_report", n.finalizeReport)
    .addEdge(START, "collect_data")
    .addConditionalEdges("collect_data", n.routeAfterCollection, ["research_agent", "final_report"])
    .addEdge("research_agent", "bull_agent")
    .addEdge("research_agent", "bear_agent")
    // Array source = join: arbiter runs only once both bull_agent and bear_agent completed.
    .addEdge(["bull_agent", "bear_agent"], "arbiter_agent")
    .addEdge("arbiter_agent", "final_report")
    .addEdge("final_report", END)
    .compile();
}

let defaultGraph: ReturnType<typeof createResearchGraph> | null = null;
function getDefaultGraph() {
  defaultGraph ??= createResearchGraph();
  return defaultGraph;
}

export interface WorkflowProgress {
  node: NodeName;
  update: ResearchStateUpdate;
}

export interface RunWorkflowOptions {
  /** Called after every node finishes - used by the API layer to persist live status. */
  onProgress?: (progress: WorkflowProgress) => void | Promise<void>;
  graph?: ReturnType<typeof createResearchGraph>;
}

/**
 * Runs the workflow and returns the final state. Streams node updates so callers can
 * observe execution status while it runs.
 */
export async function runResearchWorkflow(
  input: { symbol: string; researchQuestion: string },
  options: RunWorkflowOptions = {},
): Promise<ResearchStateType> {
  const graph = options.graph ?? getDefaultGraph();
  const started = Date.now();
  logger.info({ symbol: input.symbol }, "Research workflow started");

  const stream = await graph.stream(
    { symbol: input.symbol, researchQuestion: input.researchQuestion, executionStatus: "collecting_data", nodeStatus: { collect_data: "running" } },
    { streamMode: ["updates", "values"], recursionLimit: 25 },
  );

  let finalState: ResearchStateType | null = null;
  for await (const [mode, chunk] of stream) {
    if (mode === "values") {
      finalState = chunk as ResearchStateType;
      continue;
    }
    for (const [node, update] of Object.entries(chunk as Record<string, ResearchStateUpdate>)) {
      logger.info({ symbol: input.symbol, node, status: update.nodeStatus?.[node as NodeName] }, "Workflow node finished");
      if (options.onProgress) {
        try {
          await options.onProgress({ node: node as NodeName, update });
        } catch (err) {
          logger.warn({ err: err instanceof Error ? err.message : err }, "onProgress callback failed");
        }
      }
    }
  }

  if (!finalState) throw new Error("Workflow produced no state");
  logger.info({ symbol: input.symbol, status: finalState.executionStatus, durationMs: Date.now() - started }, "Research workflow finished");
  return finalState;
}

