import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { createApp } from "../src/app";
import { ResearchModel } from "../src/models/research.model";
import { AppError, ProviderError } from "../src/utils/errors";
import { scrubUrl } from "../src/utils/logger";

const AUDIT_DB_URI = "mongodb://127.0.0.1:27017/verdictai_audit_test";

/**
 * Comprehensive HTTP API Audit Test Suite (PHASES 3, 4, 5, 6).
 * Runs exclusively against the isolated local test database (`verdictai_test` set in tests/setup.ts)
 * and mocks paid external APIs so zero production data is touched and zero Groq quota is spent.
 */

const mockGetMarketOverview = vi.fn();
const mockResolveCompany = vi.fn();
const mockRunWorkflow = vi.fn();
const mockGroqChatCreate = vi.fn();

vi.mock("../src/services/company.service", () => ({
  resolveCompany: (...args: unknown[]) => mockResolveCompany(...args),
  getMarketOverview: (...args: unknown[]) => mockGetMarketOverview(...args),
}));

vi.mock("../src/graph/research.graph", () => ({
  runResearchWorkflow: (...args: unknown[]) => mockRunWorkflow(...args),
}));

vi.mock("../src/config/groq", async () => {
  const actual = await vi.importActual<typeof import("../src/config/groq")>("../src/config/groq");
  return {
    ...actual,
    groqChatClient: {
      chat: {
        completions: {
          create: (...args: unknown[]) => mockGroqChatCreate(...args),
        },
      },
    },
  };
});

const app = createApp();

function makeMockWorkflowResult(symbol: string, question: string, status: "completed" | "failed" = "completed") {
  const now = new Date().toISOString();
  const isIndian = symbol.endsWith(".NS") || symbol.endsWith(".BO");
  const companyName =
    symbol === "TCS.NS"
      ? "Tata Consultancy Services Limited"
      : symbol === "RELIANCE.NS"
        ? "Reliance Industries Limited"
        : symbol === "AAPL"
          ? "Apple Inc."
          : symbol === "NVDA"
            ? "NVIDIA Corporation"
            : `${symbol} Corp`;

  return {
    symbol,
    researchQuestion: question,
    companyProfile: {
      status: "available",
      data: { symbol, companyName, currency: isIndian ? "INR" : "USD" },
      source: { provider: isIndian ? "yfinance" : "Financial Modeling Prep", endpoint: "/profile", retrievedAt: now },
    },
    financialData: null,
    stockData: null,
    webResearch: { queries: [], results: [], retrievedAt: now },
    sources: [
      { id: "F1", type: "financial_data", title: `Company profile - ${symbol}`, url: "/profile", provider: isIndian ? "yfinance" : "Financial Modeling Prep", publishedDate: null, retrievedAt: now },
      { id: "S1", type: "web", title: `${companyName} recent earnings`, url: "https://example.com/earnings", provider: "Tavily", publishedDate: "2026-11-01", retrievedAt: now },
    ],
    dataAvailability: { companyProfile: "available", webResearch: "available" },
    dataWarnings: [],
    promptContext: null,
    researchFindings: status === "completed" ? { companyOverview: `${companyName} overview.` } : null,
    bullAnalysis: status === "completed" ? { thesis: `Bullish on ${companyName}.` } : null,
    bearAnalysis: status === "completed" ? { thesis: `Risks for ${companyName}.` } : null,
    arbiterAnalysis: status === "completed" ? { overallStance: "cautiously_positive", confidence: { level: "medium", score: 68, explanation: "Solid facts." } } : null,
    agentMeta: {},
    finalReport:
      status === "completed"
        ? {
            symbol,
            companyName,
            question,
            status: "completed",
            disclaimer: "Informational only.",
            companyOverview: { facts: { symbol, companyName }, interpretation: { overview: `${companyName} overview.`, businessModel: "Core business." } },
            financialAnalysis: { facts: { computedMetrics: { revenueGrowthYoY: 0.12 } }, interpretation: null, importantMetrics: [] },
            stockAnalysis: { facts: {}, interpretation: null },
            recentDevelopments: [],
            researchFindings: { contentType: "ai_interpretation", status: "completed", data: { keyFindings: [] } },
            bullAnalysis: { contentType: "ai_interpretation", status: "completed", data: { thesis: `Bullish on ${companyName}.`, bullishArguments: [], keyAssumptions: [] } },
            bearAnalysis: { contentType: "ai_interpretation", status: "completed", data: { thesis: `Risks for ${companyName}.`, bearishArguments: [], marketRisks: [] } },
            arbiterAnalysis: {
              contentType: "ai_interpretation",
              status: "completed",
              data: { overallStance: "cautiously_positive", confidence: { level: "medium", score: 68, explanation: "Solid facts." } },
            },
            sources: [
              { id: "F1", type: "financial_data", title: `Company profile - ${symbol}`, url: "/profile", provider: isIndian ? "yfinance" : "Financial Modeling Prep", publishedDate: null, retrievedAt: now, cited: true },
              { id: "S1", type: "web", title: `${companyName} recent earnings`, url: "https://example.com/earnings", provider: "Tavily", publishedDate: "2026-11-01", retrievedAt: now, cited: true },
            ],
            createdAt: now,
          }
        : null,
    executionStatus: status,
    nodeStatus: { collect_data: status === "completed" ? "completed" : "failed", final_report: "completed" },
    errors: status === "failed" ? [{ node: "collect_data", message: "Upstream provider failure", recoverable: false, at: now }] : [],
  };
}

describe("Complete Backend API Audit", () => {
  beforeAll(async () => {
    await mongoose.connect(AUDIT_DB_URI, { serverSelectionTimeoutMS: 10_000 });
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    await ResearchModel.deleteMany({});

    mockResolveCompany.mockImplementation(async (symbol: string) => ({
      status: "available",
      data: { symbol, companyName: `${symbol} Corp` },
      source: { provider: "Financial Modeling Prep", endpoint: "/profile", retrievedAt: new Date().toISOString() },
    }));

    mockGetMarketOverview.mockImplementation(async (symbol: string) => ({
      symbol,
      profile: { symbol, companyName: `${symbol} Corp` },
      quote: { status: "available", data: { symbol, price: 250.5 }, source: { provider: "yfinance", endpoint: "/profile", retrievedAt: new Date().toISOString() } },
      performance: { return1Y: 0.15, maxDrawdown1Y: -0.12 },
      priceHistoryStatus: "available",
      retrievedAt: new Date().toISOString(),
    }));

    mockRunWorkflow.mockImplementation(async (input: { symbol: string; researchQuestion: string }) =>
      makeMockWorkflowResult(input.symbol, input.researchQuestion, "completed"),
    );

    mockGroqChatCreate.mockResolvedValue({
      model: "openai/gpt-oss-20b",
      choices: [{ message: { content: "Based on the report, growth is solid [F1] with strong earnings momentum [S1]." } }],
    });
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase().catch(() => undefined);
    await mongoose.disconnect();
  });

  describe("Health, Root, 404 & Secret Redaction", () => {
    it("GET / returns API info envelope", async () => {
      const res = await request(app).get("/");
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: { name: "VerdictAI API", docs: "/api/health" } });
    });

    it("GET /api/health returns 200 without leaking any secrets or credentials", async () => {
      const res = await request(app).get("/api/health");
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("ok");
      expect(res.body.data.database.status).toBe("connected");
      const raw = JSON.stringify(res.body);
      expect(raw).not.toContain("test-groq-key");
      expect(raw).not.toContain("test-fmp-key");
      expect(raw).not.toContain("test-tavily-key");
      expect(raw).not.toContain("mongodb://");
    });

    it("unknown routes return structured 404 NOT_FOUND", async () => {
      const res = await request(app).get("/api/does-not-exist");
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    });

    it("scrubUrl redacts apikey and api_token parameters cleanly", () => {
      expect(scrubUrl("https://financialmodelingprep.com/stable/profile?symbol=AAPL&apikey=SECRET123")).toBe(
        "https://financialmodelingprep.com/stable/profile?symbol=AAPL&apikey=[REDACTED]",
      );
      expect(scrubUrl("https://eodhd.com/api/eod/TCS.NSE?api_token=TOPSECRET&fmt=json")).toBe(
        "https://eodhd.com/api/eod/TCS.NSE?api_token=[REDACTED]&fmt=json",
      );
    });
  });

  describe("GET /api/market/:symbol (US, Indian & Error Handling)", () => {
    it("returns market overview for US and Indian tickers", async () => {
      for (const sym of ["NVDA", "AAPL", "RELIANCE.NS", "TCS.NS"]) {
        const res = await request(app).get(`/api/market/${sym}`);
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.symbol).toBe(sym);
      }
    });

    it("rejects invalid or overly long symbols with 400 VALIDATION_ERROR", async () => {
      for (const bad of ["BAD$$$", "THIS_SYMBOL_IS_WAY_TOO_LONG_12345", "-NEG"]) {
        const res = await request(app).get(`/api/market/${encodeURIComponent(bad)}`);
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
      }
    });

    it("maps provider failures to accurate HTTP status codes without crashing", async () => {
      mockGetMarketOverview.mockRejectedValueOnce(AppError.notFound("No company profile found"));
      const notFound = await request(app).get("/api/market/ZZZZZZ");
      expect(notFound.status).toBe(404);
      expect(notFound.body.error.code).toBe("NOT_FOUND");

      mockGetMarketOverview.mockRejectedValueOnce(new ProviderError("fmp", "rate_limit", "429 too many requests", 429));
      const rateLimited = await request(app).get("/api/market/NVDA");
      expect(rateLimited.status).toBe(429);
      expect(rateLimited.body.error.code).toBe("PROVIDER_RATE_LIMIT");

      mockGetMarketOverview.mockRejectedValueOnce(new ProviderError("yfinance", "network", "ECONNREFUSED"));
      const networkErr = await request(app).get("/api/market/TCS.NS");
      expect(networkErr.status).toBe(502);
      expect(networkErr.body.error.code).toBe("PROVIDER_NETWORK");

      mockGetMarketOverview.mockRejectedValueOnce(new Error("Unexpected internal bug"));
      const internal = await request(app).get("/api/market/AAPL");
      expect(internal.status).toBe(500);
      expect(internal.body.error.code).toBe("INTERNAL_ERROR");
      expect(JSON.stringify(internal.body)).not.toContain("stack");
    });
  });

  describe("POST /api/research (Validation, Sync/Async, Mismatch & Error Handling)", () => {
    it("rejects malformed JSON body with 400 INVALID_JSON", async () => {
      const res = await request(app)
        .post("/api/research")
        .set("Content-Type", "application/json")
        .send('{"symbol": "NVDA"');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("INVALID_JSON");
    });

    it("rejects missing fields, invalid types, short/long questions", async () => {
      const missing = await request(app).post("/api/research").send({});
      expect(missing.status).toBe(400);
      expect(missing.body.error.code).toBe("VALIDATION_ERROR");

      const wrongType = await request(app).post("/api/research").send({ symbol: 12345, question: true });
      expect(wrongType.status).toBe(400);
      expect(wrongType.body.error.code).toBe("VALIDATION_ERROR");

      const tooShort = await request(app).post("/api/research").send({ symbol: "NVDA", question: "hi" });
      expect(tooShort.status).toBe(400);

      const tooLong = await request(app).post("/api/research").send({ symbol: "NVDA", question: "a".repeat(501) });
      expect(tooLong.status).toBe(400);
    });

    it("rejects ambiguous conglomerate references with 400 AMBIGUOUS_COMPANY_REFERENCE", async () => {
      const res = await request(app).post("/api/research").send({ symbol: "TCS.NS", question: "Is Tata a good investment?" });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("AMBIGUOUS_COMPANY_REFERENCE");
      expect(await ResearchModel.countDocuments({})).toBe(0);
    });

    it("supports async: true (202 Accepted) and sync workflow failure (502)", async () => {
      const asyncRes = await request(app)
        .post("/api/research")
        .send({ symbol: "RELIANCE.NS", question: "What are Reliance's cash flow trends?", async: true });
      expect(asyncRes.status).toBe(202);
      expect(asyncRes.body.data.statusUrl).toMatch(/^\/api\/research\/[a-f0-9]{24}\/status$/i);
      expect(asyncRes.body.data.reportUrl).toMatch(/^\/api\/research\/[a-f0-9]{24}$/i);

      // Wait briefly for background promise to settle cleanly
      await new Promise((r) => setTimeout(r, 50));

      mockRunWorkflow.mockResolvedValueOnce(makeMockWorkflowResult("AAPL", "Is Apple financially strong?", "failed"));
      const failedSync = await request(app)
        .post("/api/research")
        .send({ symbol: "AAPL", question: "Is Apple financially strong?", async: false });
      expect(failedSync.status).toBe(502);
      expect(failedSync.body.success).toBe(false);
      expect(failedSync.body.data.status).toBe("failed");
    });
  });

  describe("GET /api/research (Pagination, Filtering) & Database Error Resilience", () => {
    it("supports pagination, symbol filtering, status filtering, and rejects invalid query params", async () => {
      await request(app).post("/api/research").send({ symbol: "NVDA", question: "Is NVIDIA strong?" });
      await request(app).post("/api/research").send({ symbol: "AAPL", question: "Is Apple strong?" });
      await request(app).post("/api/research").send({ symbol: "TCS.NS", question: "Is TCS strong?" });

      const page1 = await request(app).get("/api/research?page=1&limit=2");
      expect(page1.status).toBe(200);
      expect(page1.body.data).toHaveLength(2);
      expect(page1.body.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });

      const page2 = await request(app).get("/api/research?page=2&limit=2");
      expect(page2.status).toBe(200);
      expect(page2.body.data).toHaveLength(1);

      const bySymbol = await request(app).get("/api/research?symbol=TCS.NS&status=completed");
      expect(bySymbol.status).toBe(200);
      expect(bySymbol.body.data).toHaveLength(1);
      expect(bySymbol.body.data[0].symbol).toBe("TCS.NS");

      const badQuery = await request(app).get("/api/research?page=0&limit=999&status=invalid_status");
      expect(badQuery.status).toBe(400);
      expect(badQuery.body.error.code).toBe("VALIDATION_ERROR");
    });

    it("handles database read errors gracefully with 500 INTERNAL_ERROR", async () => {
      const spy = vi.spyOn(ResearchModel, "findById").mockRejectedValueOnce(new Error("Simulated MongoDB timeout"));
      const fakeId = new mongoose.Types.ObjectId().toHexString();
      const res = await request(app).get(`/api/research/${fakeId}`);
      spy.mockRestore();

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("POST /api/research/:id/chat (Context Isolation & Edge Cases)", () => {
    it("isolates context strictly per report ID and rejects malformed/incomplete chat requests", async () => {
      const r1 = await request(app).post("/api/research").send({ symbol: "NVDA", question: "Is NVIDIA strong?" });
      const r2 = await request(app).post("/api/research").send({ symbol: "TCS.NS", question: "Is TCS strong?" });
      const nvdaId = r1.body.data.id as string;
      const tcsId = r2.body.data.id as string;

      // Valid question on NVDA passes NVDA context ONLY
      const chatNvda = await request(app).post(`/api/research/${nvdaId}/chat`).send({ message: "Why did the Arbiter give this verdict?" });
      expect(chatNvda.status).toBe(200);
      expect(chatNvda.body.data.citations).toEqual(["F1", "S1"]);
      const nvdaSystemPrompt = mockGroqChatCreate.mock.calls[0][0].messages[0].content as string;
      expect(nvdaSystemPrompt).toContain("NVDA");
      expect(nvdaSystemPrompt).not.toContain("TCS.NS");

      // Valid question on TCS passes TCS context ONLY
      const chatTcs = await request(app).post(`/api/research/${tcsId}/chat`).send({ message: "Explain the verdict" });
      expect(chatTcs.status).toBe(200);
      const tcsSystemPrompt = mockGroqChatCreate.mock.calls[1][0].messages[0].content as string;
      expect(tcsSystemPrompt).toContain("TCS.NS");
      expect(tcsSystemPrompt).not.toContain("NVIDIA Corporation");

      // Asking about TCS inside NVDA's chat is blocked without hitting Groq
      const cross = await request(app).post(`/api/research/${nvdaId}/chat`).send({ message: "How is TCS performing?" });
      expect(cross.status).toBe(200);
      expect(cross.body.data.scopeBlocked).toBe(true);
      expect(cross.body.data.blockReason).toBe("cross_company");
      expect(mockGroqChatCreate).toHaveBeenCalledTimes(2);

      // Incomplete report (no finalReport) returns 400 BAD_REQUEST
      const pendingDoc = await ResearchModel.create({ symbol: "AAPL", researchQuestion: "Is Apple strong?", status: "pending", finalReport: null });
      const pendingChat = await request(app).post(`/api/research/${pendingDoc._id}/chat`).send({ message: "Explain the verdict" });
      expect(pendingChat.status).toBe(400);
      expect(pendingChat.body.error.code).toBe("BAD_REQUEST");

      // Malformed JSON and missing message rejected with 400
      const badJson = await request(app).post(`/api/research/${nvdaId}/chat`).set("Content-Type", "application/json").send('{"message":');
      expect(badJson.status).toBe(400);
      expect(badJson.body.error.code).toBe("INVALID_JSON");

      const emptyMsg = await request(app).post(`/api/research/${nvdaId}/chat`).send({ message: "a" });
      expect(emptyMsg.status).toBe(400);
      expect(emptyMsg.body.error.code).toBe("VALIDATION_ERROR");

      // Non-existent ID returns 404
      const missingId = new mongoose.Types.ObjectId().toHexString();
      const missingChat = await request(app).post(`/api/research/${missingId}/chat`).send({ message: "Explain the verdict" });
      expect(missingChat.status).toBe(404);
    });
  });

  describe("DELETE /api/research/:id (Cleanup & Post-Delete Verification)", () => {
    it("removes report cleanly so get/status/chat/delete all return 404 afterward", async () => {
      const created = await request(app).post("/api/research").send({ symbol: "TCS.NS", question: "Is TCS strong?" });
      const id = created.body.data.id as string;

      const del = await request(app).delete(`/api/research/${id}`);
      expect(del.status).toBe(200);
      expect(del.body.data).toEqual({ deleted: true, id, symbol: "TCS.NS" });

      expect((await request(app).get(`/api/research/${id}`)).status).toBe(404);
      expect((await request(app).get(`/api/research/${id}/status`)).status).toBe(404);
      expect((await request(app).post(`/api/research/${id}/chat`).send({ message: "Explain verdict" })).status).toBe(404);
      expect((await request(app).delete(`/api/research/${id}`)).status).toBe(404);
      expect((await request(app).delete("/api/research/not-a-valid-id")).status).toBe(400);
    });
  });
});

