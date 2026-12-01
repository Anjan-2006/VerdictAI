import type { Request, Response } from "express";
import { getMarketOverview } from "../services/company.service";

/**
 * GET /api/market/:symbol
 * Retrieves basic company profile, current quote, and 1-year price performance.
 */
export async function getMarketData(_req: Request, res: Response): Promise<void> {
  const { symbol } = res.locals.validated.params as { symbol: string };
  const overview = await getMarketOverview(symbol);

  res.status(200).json({
    success: true,
    data: overview,
  });
}

