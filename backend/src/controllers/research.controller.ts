import type { Request, Response } from "express";
import type { ChatReportBody, ListResearchQuery, StartResearchBody } from "../schemas/research.schema";
import { answerReportQuestion } from "../services/reportChat.service";
import { createResearch, deleteResearchById, executeResearch, getResearchById, getResearchStatus, listResearch } from "../services/research.service";
import { AppError } from "../utils/errors";
import { logger } from "../utils/logger";
import { validateQuestionAgainstCompany } from "../utils/questionValidation";

/**
 * POST /api/research
 * Validates the ticker and question relevance, creates a MongoDB record, and runs the LangGraph workflow.
 * Synchronous by default (MVP); pass `"async": true` to return 202 immediately and poll.
 */
export async function startResearch(_req: Request, res: Response): Promise<void> {
  const { symbol, question, async: runAsync } = res.locals.validated.body as StartResearchBody;

  const relevance = validateQuestionAgainstCompany(symbol, question);
  if (relevance.status !== "valid") {
    throw new AppError(
      relevance.message ?? "Investment question does not match the selected company.",
      400,
      relevance.status === "mismatch" ? "COMPANY_QUESTION_MISMATCH" : "AMBIGUOUS_COMPANY_REFERENCE",
      [{ path: "question", message: relevance.message ?? "Question mismatch." }],
    );
  }

  const doc = await createResearch(symbol, question);
  const id = String(doc._id);

  if (runAsync) {
    // Fire-and-forget; executeResearch handles all errors internally and persists status.
    void executeResearch(id).catch((err) => {
      logger.error({ id, err: err instanceof Error ? err.message : err }, "Background research execution failed");
    });

    res.status(202).json({
      success: true,
      data: {
        id,
        symbol: doc.symbol,
        companyName: doc.companyName,
        question: doc.researchQuestion,
        status: doc.status,
        statusUrl: `/api/research/${id}/status`,
        reportUrl: `/api/research/${id}`,
      },
    });
    return;
  }

  const completed = await executeResearch(id);
  const statusCode = completed.status === "failed" ? 502 : 201;

  res.status(statusCode).json({
    success: completed.status !== "failed",
    data: {
      id: String(completed._id),
      status: completed.status,
      durationMs: completed.durationMs,
      report: completed.finalReport,
      error: completed.error,
    },
  });
}

/**
 * GET /api/research/:id
 * Returns the full persisted research report and metadata.
 */
export async function getResearch(_req: Request, res: Response): Promise<void> {
  const { id } = res.locals.validated.params as { id: string };
  const doc = await getResearchById(id);

  res.status(200).json({
    success: true,
    data: doc.toJSON(),
  });
}

/**
 * GET /api/research/:id/status
 * Lightweight polling endpoint for async research runs.
 */
export async function getResearchProgress(_req: Request, res: Response): Promise<void> {
  const { id } = res.locals.validated.params as { id: string };
  const status = await getResearchStatus(id);

  res.status(200).json({
    success: true,
    data: status,
  });
}

/**
 * GET /api/research
 * Lists previous research reports ordered by creation date (newest first).
 */
export async function getResearchList(_req: Request, res: Response): Promise<void> {
  const query = res.locals.validated.query as ListResearchQuery;
  const result = await listResearch(query);

  res.status(200).json({
    success: true,
    data: result.items,
    pagination: result.pagination,
  });
}

/**
 * DELETE /api/research/:id
 * Permanently deletes a persisted research report from MongoDB.
 */
export async function deleteResearch(_req: Request, res: Response): Promise<void> {
  const { id } = res.locals.validated.params as { id: string };
  const deleted = await deleteResearchById(id);

  res.status(200).json({
    success: true,
    data: { deleted: true, ...deleted },
  });
}

/**
 * POST /api/research/:id/chat
 * Answers follow-up questions grounded strictly in the persisted research report.
 */
export async function chatAboutResearch(_req: Request, res: Response): Promise<void> {
  const { id } = res.locals.validated.params as { id: string };
  const { message, history } = res.locals.validated.body as ChatReportBody;
  const result = await answerReportQuestion(id, message, history);

  res.status(200).json({
    success: true,
    data: result,
  });
}

