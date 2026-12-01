/**
 * Default environment variables for offline unit/API tests so `src/config/env.ts`
 * can boot without requiring real paid API credentials.
 */
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
process.env.GROQ_API_KEY ||= "test-groq-key";
process.env.GROQ_MODEL ||= "openai/gpt-oss-120b";
process.env.GROQ_MODEL_FAST ||= "openai/gpt-oss-20b";
process.env.FMP_API_KEY ||= "test-fmp-key";
process.env.FMP_PLAN ||= "free";
process.env.TAVILY_API_KEY ||= "test-tavily-key";
process.env.MONGODB_URI ||= "mongodb://127.0.0.1:27017/verdictai_test";

