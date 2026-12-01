import { beforeEach, describe, expect, it, vi } from "vitest";
import { chatReportBodySchema } from "../src/schemas/research.schema";

const mockCreateCompletion = vi.fn();
const mockGetResearchById = vi.fn();

vi.mock("../src/config/groq", () => ({
  groqChatClient: {
    chat: {
      completions: {
        create: (...args: unknown[]) => mockCreateCompletion(...args),
      },
    },
  },
}));

vi.mock("../src/services/research.service", () => ({
  getResearchById: (...args: unknown[]) => mockGetResearchById(...args),
}));

import { answerReportQuestion, evaluateReportChatScope } from "../src/services/reportChat.service";

const SAMPLE_REPORT_ID = "6b0eaf3729e50a837016a04d";
const OTHER_REPORT_ID = "6b0ece036f70fb30fe6918a7";

function makeMockReportDoc() {
  return {
    _id: SAMPLE_REPORT_ID,
    symbol: "TCS.NS",
    companyName: "Tata Consultancy Services Limited",
    createdAt: "2026-12-01T11:27:51.007Z",
    finalReport: {
      symbol: "TCS.NS",
      companyName: "Tata Consultancy Services Limited",
      question: "Is TCS financially strong?",
      status: "completed",
      createdAt: "2026-12-01T11:27:51.007Z",
      companyOverview: {
        interpretation: { overview: "TCS is a global IT services company.", businessModel: "Consulting and IT services." },
      },
      stockAnalysis: { facts: { quote: { price: 2625.1 } } },
      financialAnalysis: {
        facts: {
          computedMetrics: { revenueGrowthYoY: 0.046, operatingMargin: 0.245, netMargin: 0.192 },
          latestKeyMetrics: { evToEbitda: 14.5 },
          latestRatios: { priceToEarnings: 22.1 },
          recoveredMetrics: [],
        },
      },
      researchFindings: {
        data: {
          financialPerformance: { summary: "Steady margins and modest 4.6% YoY revenue growth." },
          importantMetrics: [],
          keyFindings: [{ category: "profitability", finding: "Operating margin at 24.5%", sourceIds: ["F4"] }],
          dataGaps: ["Quarterly cash flow statement unavailable from primary provider."],
        },
      },
      bullAnalysis: {
        data: { thesis: "High margins and strong balance sheet.", bullishArguments: [], keyAssumptions: [] },
      },
      bearAnalysis: {
        data: { thesis: "Slowing revenue growth at 4.6% YoY.", bearishArguments: [], marketRisks: [] },
      },
      arbiterAnalysis: {
        data: {
          overallStance: "cautiously_positive",
          confidence: { level: "medium", score: 70, explanation: "Solid annual data." },
          answerToResearchQuestion: "TCS has strong profitability but modest growth.",
          overallAssessment: "Balanced risk/reward.",
          balancedConclusion: "Cautiously positive.",
        },
      },
      dataAvailability: { annualIncomeStatements: "available", quarterlyCashFlowStatements: "unavailable" },
      sources: [
        { id: "F4", title: "Annual income statements - TCS.NS", provider: "yfinance", type: "financial_data" },
        { id: "F10", title: "Key financial metrics - TCS.NS", provider: "yfinance", type: "financial_data" },
        { id: "S6", title: "TCS Financial Results Q4", provider: "Tavily", type: "web" },
      ],
    },
  };
}

describe("Strictly report-grounded AI chat assistant", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetResearchById.mockResolvedValue(makeMockReportDoc());
  });

  it("answers valid report questions strictly from the opened report ID and extracts citations", async () => {
    mockCreateCompletion.mockResolvedValue({
      model: "openai/gpt-oss-20b",
      choices: [
        {
          message: {
            content:
              "The Arbiter gave a **cautiously positive** verdict (70/100) because TCS maintains a 24.5% operating margin [F4](http://localhost:5174/#source-F4), while revenue growth slowed to 4.6% YoY [F4, S6].",
          },
        },
      ],
    });

    const result = await answerReportQuestion(SAMPLE_REPORT_ID, "Why did the Arbiter give this verdict?");

    expect(mockGetResearchById).toHaveBeenCalledWith(SAMPLE_REPORT_ID);
    expect(mockCreateCompletion).toHaveBeenCalledTimes(1);
    const systemMsg = mockCreateCompletion.mock.calls[0][0].messages[0].content as string;
    expect(systemMsg).toContain("TCS.NS");
    expect(systemMsg).toContain("NOT a general-purpose financial chatbot");
    expect(result.scopeBlocked).toBeUndefined();
    expect(result.citations).toEqual(["F4", "S6"]);
    // Markdown URL links on citation tags are normalized to clean [F4]
    expect(result.reply).not.toContain("http://localhost");
    expect(result.reply).toContain("[F4]");
  });

  it("allows beginner-friendly financial terminology questions grounded in the report", async () => {
    mockCreateCompletion.mockResolvedValue({
      model: "openai/gpt-oss-20b",
      choices: [
        {
          message: {
            content: "P/E ratio compares a stock's price to its earnings per share. In this report, TCS trades at 22.1x P/E [F10].",
          },
        },
      ],
    });

    const result = await answerReportQuestion(SAMPLE_REPORT_ID, "Explain P/E ratio in simple terms");
    expect(mockCreateCompletion).toHaveBeenCalledTimes(1);
    expect(result.citations).toEqual(["F10"]);
  });

  it("blocks cross-company questions without invoking the LLM", async () => {
    const result = await answerReportQuestion(SAMPLE_REPORT_ID, "Is Apple a good long-term investment?");
    expect(result.scopeBlocked).toBe(true);
    expect(result.blockReason).toBe("cross_company");
    expect(result.reply).toMatch(/restricted to the currently opened report/i);
    expect(result.reply).toMatch(/TCS\.NS/);
    expect(result.citations).toEqual([]);
    expect(mockCreateCompletion).not.toHaveBeenCalled();
  });

  it("blocks live stock price and real-time market update questions without invoking the LLM", async () => {
    const result = await answerReportQuestion(SAMPLE_REPORT_ID, "What is the live stock price right now?");
    expect(result.scopeBlocked).toBe(true);
    expect(result.blockReason).toBe("live_market");
    expect(result.reply).toMatch(/live stock prices or real-time market updates/i);
    expect(mockCreateCompletion).not.toHaveBeenCalled();
  });

  it("blocks attempts to generate or start a new research analysis from chat", async () => {
    const result = await answerReportQuestion(SAMPLE_REPORT_ID, "Generate a new report for Tesla");
    expect(result.scopeBlocked).toBe(true);
    expect(result.blockReason).toBe("new_analysis_request");
    expect(result.reply).toMatch(/cannot start or generate a new research analysis/i);
    expect(mockCreateCompletion).not.toHaveBeenCalled();
  });

  it("blocks attempts to access another report's context by ID or phrasing", async () => {
    const byId = await answerReportQuestion(SAMPLE_REPORT_ID, `Compare this with report ${OTHER_REPORT_ID}`);
    expect(byId.scopeBlocked).toBe(true);
    expect(byId.blockReason).toBe("cross_report_access");
    expect(mockCreateCompletion).not.toHaveBeenCalled();

    const byPhrase = evaluateReportChatScope("Open my other research report and compare", {
      reportId: SAMPLE_REPORT_ID,
      symbol: "TCS.NS",
      companyName: "Tata Consultancy Services Limited",
    });
    expect(byPhrase.allowed).toBe(false);
    if (!byPhrase.allowed) expect(byPhrase.reason).toBe("cross_report_access");

    // Request body schema rejects injected reportId or symbol fields
    const bodyCheck = chatReportBodySchema.safeParse({
      message: "Why did the Arbiter give this verdict?",
      reportId: OTHER_REPORT_ID,
    });
    expect(bodyCheck.success).toBe(false);
  });

  it("blocks clearly unrelated general questions without invoking the LLM", async () => {
    const result = await answerReportQuestion(SAMPLE_REPORT_ID, "Write a Python script to sort a list");
    expect(result.scopeBlocked).toBe(true);
    expect(result.blockReason).toBe("unrelated_general");
    expect(result.reply).toMatch(/equity research report/i);
    expect(mockCreateCompletion).not.toHaveBeenCalled();
  });

  it("honestly states when requested information is absent from the report and strips invalid citations", async () => {
    mockCreateCompletion.mockResolvedValue({
      model: "openai/gpt-oss-20b",
      choices: [
        {
          message: {
            content:
              "This report does not contain enough information to answer that reliably because quarterly cash flow statements were unavailable [F99].",
          },
        },
      ],
    });

    const result = await answerReportQuestion(SAMPLE_REPORT_ID, "What was TCS's exact Q2 free cash flow?");
    expect(result.reply).toMatch(/does not contain enough information/i);
    // Invalid citation [F99] is not returned in citations
    expect(result.citations).toEqual([]);
  });
});

