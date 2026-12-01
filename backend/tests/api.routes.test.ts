import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { connectDatabase, disconnectDatabase } from "../src/config/database";
import { createApp } from "../src/app";
import { ResearchModel } from "../src/models/research.model";

/**
 * End-to-end Express + MongoDB tests (no external paid APIs hit).
 * Uses local MongoDB from MONGODB_URI to test persistence, listing, status polling,
 * health reporting, and Zod request validation.
 */

const app = createApp();

vi.mock("../src/services/company.service", () => ({
  resolveCompany: vi.fn(async (symbol: string) => ({
    status: "available",
    data: {
      symbol,
      companyName: `${symbol} Corp`,
      exchange: "NASDAQ",
      currency: "USD",
      sector: "Technology",
      industry: "Software",
      country: "US",
      ceo: "Jane Doe",
      website: "https://example.com",
      description: "Sample company",
      fullTimeEmployees: 5000,
      ipoDate: "2020-01-01",
      marketCap: 100_000_000_000,
      beta: 1.1,
      image: null,
      isEtf: false,
      isActivelyTrading: true,
    },
    source: { provider: "Financial Modeling Prep", endpoint: "https://financialmodelingprep.com/stable/profile", retrievedAt: new Date().toISOString() },
  })),
  getMarketOverview: vi.fn(async (symbol: string) => ({
    symbol,
    profile: { symbol, companyName: `${symbol} Corp` },
    quote: { status: "available", data: { symbol, price: 123.45 }, source: { provider: "Financial Modeling Prep", endpoint: "/quote", retrievedAt: new Date().toISOString() } },
    performance: null,
    priceHistoryStatus: "unavailable",
    retrievedAt: new Date().toISOString(),
  })),
}));

vi.mock("../src/graph/research.graph", () => ({
  runResearchWorkflow: vi.fn(async (input: { symbol: string; researchQuestion: string }) => ({
    symbol: input.symbol,
    researchQuestion: input.researchQuestion,
    companyProfile: { status: "available", data: { symbol: input.symbol, companyName: `${input.symbol} Corp` }, source: { provider: "Financial Modeling Prep", endpoint: "/profile", retrievedAt: new Date().toISOString() } },
    financialData: null,
    stockData: null,
    webResearch: { queries: [], results: [], retrievedAt: new Date().toISOString() },
    sources: [],
    dataAvailability: { companyProfile: "available" },
    dataWarnings: [],
    promptContext: null,
    researchFindings: null,
    bullAnalysis: null,
    bearAnalysis: null,
    arbiterAnalysis: { overallStance: "neutral", confidence: { level: "medium", score: 60, explanation: "mocked" } },
    agentMeta: {},
    finalReport: {
      symbol: input.symbol,
      companyName: `${input.symbol} Corp`,
      question: input.researchQuestion,
      status: "completed",
      disclaimer: "Not financial advice.",
      companyOverview: { facts: { symbol: input.symbol, companyName: `${input.symbol} Corp` }, interpretation: null },
      financialAnalysis: { facts: {}, interpretation: null, importantMetrics: [] },
      stockAnalysis: { facts: {}, interpretation: null },
      recentDevelopments: [],
      researchFindings: { contentType: "ai_interpretation", status: "completed", data: null },
      bullAnalysis: { contentType: "ai_interpretation", status: "completed", data: null },
      bearAnalysis: { contentType: "ai_interpretation", status: "completed", data: null },
      arbiterAnalysis: { contentType: "ai_interpretation", status: "completed", data: { overallStance: "neutral" } },
      sources: [],
      createdAt: new Date().toISOString(),
    },
    executionStatus: "completed",
    nodeStatus: { collect_data: "completed", final_report: "completed" },
    errors: [],
  })),
}));

describe("REST API & MongoDB integration", () => {
  beforeAll(async () => {
    await connectDatabase();
  });

  beforeEach(async () => {
    await ResearchModel.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase().catch(() => undefined);
    await disconnectDatabase();
  });

  it("GET /api/health returns 200 with connected database status", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe("ok");
    expect(res.body.data.database.status).toBe("connected");
  });

  it("GET /api/market/:symbol validates symbol and returns market overview", async () => {
    const bad = await request(app).get("/api/market/INVALID$$$");
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("VALIDATION_ERROR");

    const ok = await request(app).get("/api/market/nvda");
    expect(ok.status).toBe(200);
    expect(ok.body.data.symbol).toBe("NVDA");
    expect(ok.body.data.quote.data.price).toBe(123.45);
  });

  it("POST /api/research validates input, runs workflow, persists to MongoDB, and retrieves by ID & list", async () => {
    const invalid = await request(app).post("/api/research").send({ symbol: "" });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");

    const created = await request(app)
      .post("/api/research")
      .send({ symbol: "nvda", question: "Is NVIDIA's growth sustainable?" });

    expect(created.status).toBe(201);
    expect(created.body.success).toBe(true);
    expect(created.body.data.id).toMatch(/^[a-f0-9]{24}$/i);
    expect(created.body.data.report.symbol).toBe("NVDA");

    const id = created.body.data.id as string;

    const fetched = await request(app).get(`/api/research/${id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.id).toBe(id);
    expect(fetched.body.data.symbol).toBe("NVDA");
    expect(fetched.body.data.status).toBe("completed");

    const status = await request(app).get(`/api/research/${id}/status`);
    expect(status.status).toBe(200);
    expect(status.body.data.status).toBe("completed");

    const list = await request(app).get("/api/research?symbol=nvda&limit=10");
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].symbol).toBe("NVDA");
    expect(list.body.pagination.total).toBe(1);
  });

  it("returns 400 on malformed ObjectId and 404 on unknown ObjectId", async () => {
    const badId = await request(app).get("/api/research/not-an-object-id");
    expect(badId.status).toBe(400);

    const missing = await request(app).get(`/api/research/${new mongoose.Types.ObjectId().toHexString()}`);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("NOT_FOUND");
  });

  it("POST /api/research rejects company/question mismatch without creating a record", async () => {
    const res = await request(app)
      .post("/api/research")
      .send({ symbol: "NVDA", question: "Is TCS a good long-term investment?" });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("COMPANY_QUESTION_MISMATCH");

    const count = await ResearchModel.countDocuments({});
    expect(count).toBe(0);
  });

  it("POST /api/research/:id/chat enforces strict body schema and blocks out-of-scope chat queries", async () => {
    const created = await request(app)
      .post("/api/research")
      .send({ symbol: "NVDA", question: "Is NVIDIA's growth sustainable?" });
    expect(created.status).toBe(201);
    const id = created.body.data.id as string;

    // Extra field attempting to override report context is rejected
    const injected = await request(app)
      .post(`/api/research/${id}/chat`)
      .send({ message: "Explain the verdict", reportId: new mongoose.Types.ObjectId().toHexString() });
    expect(injected.status).toBe(400);
    expect(injected.body.error.code).toBe("VALIDATION_ERROR");

    // Cross-company question blocked cleanly at backend
    const crossCompany = await request(app)
      .post(`/api/research/${id}/chat`)
      .send({ message: "Is Apple a good investment?" });
    expect(crossCompany.status).toBe(200);
    expect(crossCompany.body.data.scopeBlocked).toBe(true);
    expect(crossCompany.body.data.blockReason).toBe("cross_company");

    // Live price question blocked cleanly at backend
    const livePrice = await request(app)
      .post(`/api/research/${id}/chat`)
      .send({ message: "What is the live stock price right now?" });
    expect(livePrice.status).toBe(200);
    expect(livePrice.body.data.scopeBlocked).toBe(true);
    expect(livePrice.body.data.blockReason).toBe("live_market");
  });

  it("DELETE /api/research/:id deletes a persisted report and returns 404 thereafter", async () => {
    const created = await request(app)
      .post("/api/research")
      .send({ symbol: "NVDA", question: "Is NVIDIA's growth sustainable?" });
    expect(created.status).toBe(201);
    const id = created.body.data.id as string;

    const del = await request(app).delete(`/api/research/${id}`);
    expect(del.status).toBe(200);
    expect(del.body.data.deleted).toBe(true);
    expect(del.body.data.id).toBe(id);

    const after = await request(app).get(`/api/research/${id}`);
    expect(after.status).toBe(404);

    const delAgain = await request(app).delete(`/api/research/${id}`);
    expect(delAgain.status).toBe(404);
  });
});

