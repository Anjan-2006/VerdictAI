import type { Server } from "node:http";
import { env } from "./config/env";
import { connectDatabase, disconnectDatabase } from "./config/database";
import { createApp } from "./app";
import { logger } from "./utils/logger";

/**
 * Research requests run synchronously in the MVP and can take 30-120s,
 * so the HTTP server timeouts are raised accordingly.
 */
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

async function bootstrap(): Promise<void> {
  try {
    await connectDatabase();
  } catch (err) {
    logger.fatal({ err: err instanceof Error ? err.message : err }, "Could not connect to MongoDB - check MONGODB_URI and Atlas network access");
    process.exit(1);
  }

  const app = createApp();
  const server: Server = app.listen(env.PORT, () => {
    logger.info(`VerdictAI API listening on http://localhost:${env.PORT} (${env.NODE_ENV}, model=${env.GROQ_MODEL})`);
  });
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.headersTimeout = REQUEST_TIMEOUT_MS + 1000;

  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server.close(async () => {
      await disconnectDatabase().catch(() => undefined);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => logger.error({ reason }, "Unhandled promise rejection"));
}

void bootstrap();

