import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ quiet: true });

/**
 * Treat empty strings (e.g. `GROQ_MODEL=` in .env) as "not set" so that
 * defaults apply and required checks fail with a clear message.
 */
const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const requiredSecret = (name: string) =>
  z.preprocess(
    emptyToUndefined,
    z.string({ error: `${name} is required` }).min(1, `${name} is required`),
  );

const optionalSecret = () =>
  z.preprocess(emptyToUndefined, z.string().min(1).optional());

const booleanFlag = (defaultValue: boolean) =>
  z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (normalized === "") return undefined;
      if (["true", "1", "yes", "on"].includes(normalized)) return true;
      if (["false", "0", "no", "off"].includes(normalized)) return false;
    }
    return value;
  }, z.boolean().default(defaultValue));

const envSchema = z.object({
  PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(5000)),
  NODE_ENV: z.preprocess(
    emptyToUndefined,
    z.enum(["development", "production", "test"]).default("development"),
  ),
  LOG_LEVEL: z.preprocess(
    emptyToUndefined,
    z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  ),

  GROQ_API_KEY: requiredSecret("GROQ_API_KEY"),
  /** Optional separate Groq API key dedicated to the Report Chat assistant. */
  GROQ_API_KEY_1: optionalSecret(),
  GROQ_MODEL: z.preprocess(emptyToUndefined, z.string().default("openai/gpt-oss-120b")),
  GROQ_MODEL_FAST: z.preprocess(emptyToUndefined, z.string().default("openai/gpt-oss-20b")),
  GROQ_MODEL_FALLBACK: optionalSecret(),
  GROQ_MAX_RETRIES: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(10).default(4)),
  GROQ_RETRY_BASE_DELAY_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(100).max(60000).default(2500)),
  GROQ_MAX_CONCURRENCY: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(10).default(1)),

  YFINANCE_ENABLED: booleanFlag(true),
  YFINANCE_SERVICE_URL: z.preprocess(
    emptyToUndefined,
    z.string().url("YFINANCE_SERVICE_URL must be a valid URL").default("http://127.0.0.1:8001"),
  ),

  FMP_API_KEY: optionalSecret(),
  FMP_PLAN: z.preprocess(emptyToUndefined, z.enum(["free", "paid"]).default("free")),
  EODHD_API_KEY: optionalSecret(),
  TAVILY_API_KEY: requiredSecret("TAVILY_API_KEY"),

  MONGODB_URI: z.preprocess(
    emptyToUndefined,
    z
      .string({ error: "MONGODB_URI is required" })
      .regex(/^mongodb(\+srv)?:\/\//, "MONGODB_URI must start with mongodb:// or mongodb+srv://"),
  ),

  HTTP_TIMEOUT_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(15000)),
  LLM_TIMEOUT_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(60000)),
  LLM_MAX_RETRIES: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(10).default(3)),
  LLM_TEMPERATURE: z.preprocess(emptyToUndefined, z.coerce.number().min(0).max(2).default(0.2)),
  CORS_ORIGIN: z.preprocess(emptyToUndefined, z.string().default("*")),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    // Only variable names and messages are printed - never values.
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    // eslint-disable-next-line no-console
    console.error(
      `\n[config] Invalid or missing environment variables:\n${problems}\n\n` +
        `Copy .env.example to .env and fill in the values.\n`,
    );
    process.exit(1);
  }
  return parsed.data;
}

export const env: Env = loadEnv();
export const isProduction = env.NODE_ENV === "production";
export const isTest = env.NODE_ENV === "test";
