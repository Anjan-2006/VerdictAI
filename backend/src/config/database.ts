import mongoose from "mongoose";
import { env } from "./env";
import { logger } from "../utils/logger";

mongoose.set("strictQuery", true);

export async function connectDatabase(): Promise<void> {
  mongoose.connection.on("connected", () => logger.info("MongoDB connected"));
  mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  mongoose.connection.on("error", (err) => logger.error({ err: err.message }, "MongoDB error"));

  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10_000,
  });
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}

const READY_STATES: Record<number, string> = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
};

/** Connection state plus a live ping (used by the health endpoint). */
export async function getDatabaseHealth(): Promise<{ status: string; latencyMs: number | null }> {
  const state = READY_STATES[mongoose.connection.readyState] ?? "unknown";
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return { status: state, latencyMs: null };
  }
  const started = Date.now();
  try {
    await mongoose.connection.db.admin().ping();
    return { status: "connected", latencyMs: Date.now() - started };
  } catch {
    return { status: "unreachable", latencyMs: null };
  }
}

