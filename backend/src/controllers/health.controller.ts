import type { Request, Response } from "express";
import { getDatabaseHealth } from "../config/database";
import { env } from "../config/env";

/**
 * GET /api/health
 * Reports process + database status. Does not call paid external APIs,
 * only reports whether their credentials are configured.
 */
export async function getHealth(_req: Request, res: Response): Promise<void> {
  const database = await getDatabaseHealth();
  const healthy = database.status === "connected";

  res.status(healthy ? 200 : 503).json({
    success: healthy,
    data: {
      status: healthy ? "ok" : "degraded",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      environment: env.NODE_ENV,
      database,
      llm: {
        provider: "groq",
        model: env.GROQ_MODEL,
        fastModel: env.GROQ_MODEL_FAST,
        maxConcurrency: env.GROQ_MAX_CONCURRENCY,
        configured: Boolean(env.GROQ_API_KEY),
      },
      providers: {
        yfinance: { enabled: env.YFINANCE_ENABLED, serviceUrl: env.YFINANCE_SERVICE_URL },
        fmp: { configured: Boolean(env.FMP_API_KEY), plan: env.FMP_PLAN },
        eodhd: { configured: Boolean(env.EODHD_API_KEY) },
        tavily: { configured: Boolean(env.TAVILY_API_KEY) },
      },
    },
  });
}

