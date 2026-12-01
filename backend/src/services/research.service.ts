import { Types } from "mongoose";
import { env } from "../config/env";
import { runResearchWorkflow, type WorkflowProgress } from "../graph/research.graph";
import type { ResearchStateType } from "../graph/state";
import { ResearchModel, type ResearchDocument } from "../models/research.model";
import type { ListResearchQuery } from "../schemas/research.schema";
import { AppError, errorMessage } from "../utils/errors";
import { logger } from "../utils/logger";
import { resolveCompany } from "./company.service";

/**
 * Research orchestration service (API <-> LangGraph <-> MongoDB).
 * Kept independent from Express so the same functions can later be driven by a
 * job queue for fully asynchronous execution.
 */

/** Validates the ticker and creates a `pending` research document. */
export async function createResearch(symbol: string, researchQuestion: string): Promise<ResearchDocument> {
  // Fails fast with 404 for unknown tickers before any LLM tokens are spent.
  const profile = await resolveCompany(symbol);
  return ResearchModel.create({
    symbol,
    researchQuestion,
    companyName: profile.data?.companyName ?? null,
    status: "pending",
    llmModel: env.GROQ_MODEL,
  });
}

function progressToUpdate(progress: WorkflowProgress): Record<string, unknown> {
  const $set: Record<string, unknown> = {};
  const { update } = progress;
  if (update.executionStatus) $set.status = update.executionStatus;
  for (const [node, status] of Object.entries(update.nodeStatus ?? {})) $set[`nodeStatus.${node}`] = status;
  // Persist intermediate agent outputs as they arrive (useful for polling clients).
  if (update.researchFindings) $set.researchFindings = update.researchFindings;
  if (update.bullAnalysis) $set.bullAnalysis = update.bullAnalysis;
  if (update.bearAnalysis) $set.bearAnalysis = update.bearAnalysis;
  if (update.arbiterAnalysis) $set.arbiterAnalysis = update.arbiterAnalysis;
  if (progress.node === "research_agent" || progress.node === "bull_agent" || progress.node === "bear_agent") {
    // Arbiter is next once the join completes; harmless if set slightly early.
    if (progress.node !== "research_agent") $set.status = "arbitrating";
  }
  return $set;
}

function finalStateToDocument(state: ResearchStateType, startedAt: Date) {
  const completedAt = new Date();
  const fatal = state.errors.find((e) => !e.recoverable);
  return {
    companyName: state.companyProfile?.data?.companyName ?? null,
    companyProfile: state.companyProfile,
    financialData: state.financialData,
    stockData: state.stockData,
    webResearch: state.webResearch,
    sources: state.sources,
    dataAvailability: state.dataAvailability,
    researchFindings: state.researchFindings,
    bullAnalysis: state.bullAnalysis,
    bearAnalysis: state.bearAnalysis,
    arbiterAnalysis: state.arbiterAnalysis,
    agentMeta: state.agentMeta,
    finalReport: state.finalReport,
    workflowSummary: state.finalReport?.workflowSummary ?? null,
    status: state.finalReport?.status ?? "failed",
    nodeStatus: state.nodeStatus,
    workflowErrors: state.errors,
    error: fatal?.message ?? (state.errors.length ? `${state.errors.length} step(s) failed: ${state.errors.map((e) => e.node).join(", ")}` : null),
    completedAt,
    durationMs: completedAt.getTime() - startedAt.getTime(),
  };
}

/**
 * Runs the LangGraph workflow for an existing research document, persisting
 * live status after each node and the full result at the end. Never throws:
 * unexpected failures are stored on the document as status "failed".
 */
export async function executeResearch(id: string): Promise<ResearchDocument> {
  const doc = await ResearchModel.findById(id);
  if (!doc) throw AppError.notFound(`Research ${id} not found`);

  const startedAt = new Date();
  await ResearchModel.updateOne({ _id: id }, { $set: { status: "collecting_data", startedAt, "nodeStatus.collect_data": "running" } });

  try {
    const finalState = await runResearchWorkflow(
      { symbol: doc.symbol, researchQuestion: doc.researchQuestion },
      { onProgress: (p) => ResearchModel.updateOne({ _id: id }, { $set: progressToUpdate(p) }).then(() => undefined) },
    );
    await ResearchModel.updateOne({ _id: id }, { $set: finalStateToDocument(finalState, startedAt) });
  } catch (err) {
    logger.error({ id, err: errorMessage(err) }, "Research workflow crashed");
    const completedAt = new Date();
    await ResearchModel.updateOne(
      { _id: id },
      { $set: { status: "failed", error: `Workflow crashed: ${errorMessage(err)}`, completedAt, durationMs: completedAt.getTime() - startedAt.getTime() } },
    );
  }

  const updated = await ResearchModel.findById(id);
  if (!updated) throw AppError.notFound(`Research ${id} not found`);
  return updated;
}

export async function getResearchById(id: string): Promise<ResearchDocument> {
  if (!Types.ObjectId.isValid(id)) throw AppError.badRequest("Invalid research id");
  const doc = await ResearchModel.findById(id);
  if (!doc) throw AppError.notFound(`Research ${id} not found`);
  return doc;
}

export async function getResearchStatus(id: string) {
  const doc = await ResearchModel.findById(id, { symbol: 1, status: 1, nodeStatus: 1, error: 1, workflowErrors: 1, startedAt: 1, completedAt: 1, durationMs: 1, createdAt: 1, updatedAt: 1 }).lean();
  if (!doc) throw AppError.notFound(`Research ${id} not found`);
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest };
}

export async function deleteResearchById(id: string): Promise<{ id: string; symbol: string }> {
  if (!Types.ObjectId.isValid(id)) throw AppError.badRequest("Invalid research id");
  const deleted = await ResearchModel.findByIdAndDelete(id, { projection: { symbol: 1 } }).lean();
  if (!deleted) throw AppError.notFound(`Research ${id} not found`);
  return { id: String(deleted._id), symbol: deleted.symbol };
}

export async function listResearch(query: ListResearchQuery) {
  const filter: Record<string, unknown> = {};
  if (query.symbol) filter.symbol = query.symbol;
  if (query.status) filter.status = query.status;

  const [items, total] = await Promise.all([
    ResearchModel.find(filter, {
      symbol: 1,
      companyName: 1,
      researchQuestion: 1,
      status: 1,
      error: 1,
      llmModel: 1,
      durationMs: 1,
      createdAt: 1,
      updatedAt: 1,
      "arbiterAnalysis.overallStance": 1,
      "arbiterAnalysis.confidence": 1,
    })
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    ResearchModel.countDocuments(filter),
  ]);

  return {
    items: items.map(({ _id, arbiterAnalysis, ...rest }) => {
      const arb = arbiterAnalysis as { overallStance?: string; confidence?: unknown } | null;
      return { id: String(_id), ...rest, overallStance: arb?.overallStance ?? null, confidence: arb?.confidence ?? null };
    }),
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
  };
}

