/**
 * Groq connectivity check:  npm run check:groq
 * Requires GROQ_API_KEY (and optionally GROQ_MODEL) in .env.
 */
import { checkGroqConnectivity } from "../src/config/groq";
import { invokeStructured } from "../src/utils/llm";
import { z } from "zod";

async function main() {
  const ping = await checkGroqConnectivity();
  console.log("Groq raw SDK:", ping);

  const result = await invokeStructured({
    name: "capital_check",
    schema: z.object({ country: z.string(), capital: z.string() }),
    systemPrompt: "You answer geography questions.",
    userPrompt: "What is the capital of France?",
    maxTokens: 200,
  });
  console.log("Groq structured output via", result.method, result.data, `${result.durationMs}ms`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("Groq check FAILED:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);

