import { describe, expect, it } from "vitest";
import { collectCitations, sanitizeCitations } from "../src/utils/citations";
import { extractJson } from "../src/utils/llm";
import { scrubUrl } from "../src/utils/logger";

describe("citations & llm utilities", () => {
  it("strips unknown or fabricated citation IDs while preserving valid ones", () => {
    const input = {
      summary: "Strong growth",
      items: [
        { text: "Revenue up", sourceIds: ["F1", "[S2]", "FAKE_99", "F1"] },
        { text: "Risk", sourceIds: ["S99"] },
      ],
    };

    const { value, removed } = sanitizeCitations(input, new Set(["F1", "S2"]));
    expect(value.items[0].sourceIds).toEqual(["F1", "S2"]);
    expect(value.items[1].sourceIds).toEqual([]);
    expect(removed).toEqual(["FAKE_99", "S99"]);
  });

  it("collects all cited source IDs recursively", () => {
    const cited = collectCitations({
      a: { sourceIds: ["F1", "S1"] },
      b: [{ nested: { sourceIds: ["S1", "S3"] } }],
    });
    expect([...cited].sort()).toEqual(["F1", "S1", "S3"]);
  });

  it("extracts JSON objects from fenced or prose-wrapped LLM text", () => {
    expect(extractJson('Here is the result:\n```json\n{"ok":true,"n":42}\n```')).toEqual({ ok: true, n: 42 });
    expect(extractJson('{"plain": "json"}')).toEqual({ plain: "json" });
    expect(() => extractJson("no json here")).toThrow(/No JSON object found/);
  });

  it("scrubs api keys from URLs before logging", () => {
    expect(scrubUrl("https://api.example.com/v1?symbol=NVDA&apikey=secret123&limit=5")).toBe(
      "https://api.example.com/v1?symbol=NVDA&apikey=[REDACTED]&limit=5",
    );
  });
});

