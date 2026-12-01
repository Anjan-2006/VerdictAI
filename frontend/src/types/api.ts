/**
 * Strict TypeScript contracts mirroring the VerdictAI Express backend API.
 * Never assumes fields the backend does not provide.
 */

export type ResearchStatus =
  | "pending"
  | "running"
  | "collecting_data"
  | "researching"
  | "debating"
  | "arbitrating"
  | "finalizing"
  | "completed"
  | "completed_with_errors"
  | "failed";

export type NodeName =
  | "collect_data"
  | "research_agent"
  | "bull_agent"
  | "bear_agent"
  | "arbiter_agent"
  | "final_report";

export type NodeRunStatus = "pending" | "running" | "completed" | "failed" | "skipped";

export type DataStatus =
  | "available"
  | "unavailable"
  | "error"
  | "missing_credentials"
  | "subscription_restricted"
  | "rate_limited";

export type OverallStance =
  | "positive"
  | "cautiously_positive"
  | "neutral"
  | "cautiously_negative"
  | "negative"
  | "insufficient_data";

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Array<{ path: string; message: string }>;
  };
}

export interface HealthData {
  status: "ok" | "degraded";
  uptimeSeconds: number;
  timestamp: string;
  environment: string;
  database: { status: string; latencyMs: number | null };
  llm: {
    provider: string;
    model: string;
    fastModel?: string;
    maxConcurrency?: number;
    configured: boolean;
  };
  providers: {
    yfinance?: { enabled: boolean; serviceUrl: string };
    fmp?: { configured: boolean; plan?: string };
    eodhd?: { configured: boolean };
    tavily?: { configured: boolean };
  };
}

export interface CompanyProfile {
  symbol: string;
  companyName: string | null;
  exchange: string | null;
  currency: string | null;
  sector: string | null;
  industry: string | null;
  country: string | null;
  ceo: string | null;
  website: string | null;
  description: string | null;
  fullTimeEmployees: number | null;
  ipoDate: string | null;
  marketCap: number | null;
  beta: number | null;
  image?: string | null;
}

export interface StockQuote {
  symbol: string;
  name: string | null;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  previousClose: number | null;
  dayLow: number | null;
  dayHigh: number | null;
  yearLow: number | null;
  yearHigh: number | null;
  volume: number | null;
  marketCap: number | null;
  timestamp: string | null;
}

export interface StockPerformance {
  asOf: string;
  lastClose: number;
  return1M: number | null;
  return3M: number | null;
  return6M: number | null;
  return1Y: number | null;
  high52w: number | null;
  low52w: number | null;
  distanceFrom52wHigh: number | null;
  annualizedVolatility: number | null;
  maxDrawdown1Y: number | null;
  observations: number;
}

export interface DataResult<T> {
  status: DataStatus;
  data: T | null;
  reason?: string;
  source: {
    provider: string;
    endpoint: string;
    retrievedAt: string;
  };
}

export interface MarketOverview {
  symbol: string;
  profile: CompanyProfile;
  quote: DataResult<StockQuote>;
  performance: StockPerformance | null;
  priceHistoryStatus: DataStatus;
  retrievedAt: string;
}

export interface IncomeStatement {
  date: string | null;
  fiscalYear: string | null;
  period: string | null;
  frequency?: "annual" | "quarterly";
  currency: string | null;
  revenue: number | null;
  grossProfit: number | null;
  operatingIncome: number | null;
  ebitda: number | null;
  netIncome: number | null;
  epsDiluted: number | null;
}

export interface BalanceSheet {
  date: string | null;
  fiscalYear: string | null;
  period: string | null;
  frequency?: "annual" | "quarterly";
  currency: string | null;
  cashAndEquivalents: number | null;
  cashAndShortTermInvestments: number | null;
  totalAssets: number | null;
  totalLiabilities: number | null;
  totalEquity: number | null;
  totalDebt: number | null;
  netDebt: number | null;
}

export interface CashFlowStatement {
  date: string | null;
  fiscalYear: string | null;
  period: string | null;
  frequency?: "annual" | "quarterly";
  currency: string | null;
  operatingCashFlow: number | null;
  investingCashFlow?: number | null;
  financingCashFlow?: number | null;
  capitalExpenditure: number | null;
  freeCashFlow: number | null;
}

export interface KeyMetrics {
  fiscalYear: string | null;
  enterpriseValue: number | null;
  evToSales: number | null;
  evToEbitda: number | null;
  returnOnEquity: number | null;
  returnOnAssets: number | null;
  returnOnInvestedCapital: number | null;
  freeCashFlowYield: number | null;
}

export interface FinancialRatios {
  fiscalYear: string | null;
  grossProfitMargin: number | null;
  operatingProfitMargin: number | null;
  netProfitMargin: number | null;
  priceToEarnings: number | null;
  priceToBook: number | null;
  priceToSales: number | null;
  debtToEquity: number | null;
  dividendYield: number | null;
}

export interface DerivedFinancialMetrics {
  latestFiscalYear: string | null;
  revenueGrowthYoY: number | null;
  revenueCagr: number | null;
  revenueCagrYears: number | null;
  netIncomeGrowthYoY: number | null;
  grossMargin: number | null;
  operatingMargin: number | null;
  netMargin: number | null;
  freeCashFlowMargin: number | null;
  debtToEquity: number | null;
  netDebt: number | null;
  currentRatio: number | null;
}

export interface RecoveredMetric {
  metric: string;
  originalValue: number;
  normalizedValue: number;
  originalUnit: string;
  currency: string;
  reportingPeriod: string;
  frequency: "annual" | "quarterly" | "half_year" | "nine_month";
  isCumulative: boolean;
  consolidationBasis: "consolidated" | "standalone" | "unknown";
  sourceUrl: string;
  sourceTitle: string;
  sourceTier: string;
  retrievedAt: string;
  provenance: "tavily_verified" | "estimated";
  validationStatus: string;
  notes?: string;
}

export interface ResearchFindings {
  companyOverview: string;
  businessModel: string;
  financialPerformance: {
    summary: string;
    revenueTrend: string;
    profitability: string;
    balanceSheet: string;
    cashFlow: string;
  };
  stockPerformance: string;
  importantMetrics: Array<{
    name: string;
    value: string;
    period: string;
    interpretation: string;
    sourceIds: string[];
  }>;
  recentDevelopments: Array<{
    title: string;
    summary: string;
    date: string;
    significance: "low" | "medium" | "high";
    sourceIds: string[];
  }>;
  keyFindings: Array<{
    finding: string;
    category: string;
    sourceIds: string[];
  }>;
  questionRelevance: string;
  dataGaps: string[];
}

export interface BullAnalysis {
  thesis: string;
  bullishArguments: Array<{
    argument: string;
    reasoning: string;
    strength: "strong" | "moderate" | "weak";
    sourceIds: string[];
  }>;
  growthOpportunities: Array<{
    opportunity: string;
    description: string;
    timeframe: "near_term" | "medium_term" | "long_term";
    sourceIds: string[];
  }>;
  competitiveAdvantages: Array<{
    advantage: string;
    description: string;
    sourceIds: string[];
  }>;
  financialStrengths: Array<{
    metric: string;
    observation: string;
    sourceIds: string[];
  }>;
  upsideFactors: string[];
  keyAssumptions: string[];
}

export interface BearAnalysis {
  thesis: string;
  bearishArguments: Array<{
    argument: string;
    reasoning: string;
    severity: "low" | "medium" | "high";
    sourceIds: string[];
  }>;
  financialWeaknesses: Array<{
    metric: string;
    observation: string;
    sourceIds: string[];
  }>;
  competitiveThreats: Array<{
    threat: string;
    description: string;
    sourceIds: string[];
  }>;
  marketRisks: Array<{
    risk: string;
    description: string;
    likelihood: "low" | "medium" | "high";
    sourceIds: string[];
  }>;
  downsideFactors: string[];
  challengedAssumptions: Array<{
    assumption: string;
    challenge: string;
  }>;
}

export interface ArbiterAnalysis {
  overallAssessment: string;
  strongestBullishArgument: { argument: string; whyItMatters: string; sourceIds: string[] };
  strongestBearishArgument: { argument: string; whyItMatters: string; sourceIds: string[] };
  conflictingClaims: Array<{
    topic: string;
    bullView: string;
    bearView: string;
    evaluation: string;
  }>;
  evidenceQuality: string;
  importantRisks: string[];
  keyFactorsToMonitor: Array<{ factor: string; why: string }>;
  answerToResearchQuestion: string;
  balancedConclusion: string;
  overallStance: OverallStance;
  confidence: {
    level: "low" | "medium" | "high";
    score: number;
    explanation: string;
  };
}

export interface SourceReference {
  id: string;
  type: "financial_data" | "web";
  title: string;
  url: string;
  provider: string;
  publishedDate: string | null;
  retrievedAt: string;
  cited?: boolean;
}

export interface AgentSection<T> {
  contentType: "ai_interpretation";
  status: "completed" | "failed" | "skipped";
  data: T | null;
  error?: string;
}

export interface WorkflowSummary {
  totalTokens: {
    promptTokens: number | null;
    completionTokens: number | null;
    reasoningTokens: number | null;
    totalTokens: number | null;
  };
  totalAgentDurationMs: number;
  totalRetries: number;
  successfulAgents: number;
  failedAgents: number;
  skippedAgents: number;
  providerErrors: string[];
  financialDataCompleteness: {
    primaryApi?: number;
    verifiedFallback?: number;
    estimated?: number;
    unavailable?: number;
    availableDatasets: number;
    totalDatasets: number;
    ratio: number;
  };
}

export interface FinalReport {
  symbol: string;
  companyName: string | null;
  question: string;
  status: "completed" | "completed_with_errors" | "failed";
  disclaimer: string;
  provenance?: { retrieved_data: string; ai_interpretation: string };
  companyOverview: {
    facts: CompanyProfile | null;
    interpretation: { overview: string; businessModel: string } | null;
  };
  financialAnalysis: {
    facts: {
      incomeStatements: IncomeStatement[] | null;
      balanceSheets: BalanceSheet[] | null;
      cashFlowStatements: CashFlowStatement[] | null;
      latestKeyMetrics: KeyMetrics | null;
      latestRatios: FinancialRatios | null;
      computedMetrics: DerivedFinancialMetrics;
      recoveredMetrics?: RecoveredMetric[];
    };
    interpretation: ResearchFindings["financialPerformance"] | null;
    importantMetrics: ResearchFindings["importantMetrics"];
  };
  stockAnalysis: {
    facts: { quote: StockQuote | null; performance: StockPerformance | null };
    interpretation: string | null;
  };
  recentDevelopments: Array<{
    title: string;
    summary: string;
    date: string;
    significance: string;
    basis: string;
    sources: Array<{ id: string; title: string; url: string }>;
  }>;
  growthOpportunities: BullAnalysis["growthOpportunities"];
  majorRisks: Array<{ risk: string; description: string; source: string }>;
  researchFindings: AgentSection<ResearchFindings>;
  bullAnalysis: AgentSection<BullAnalysis>;
  bearAnalysis: AgentSection<BearAnalysis>;
  arbiterAnalysis: AgentSection<ArbiterAnalysis>;
  sources: SourceReference[];
  citationAudit?: {
    totalClaimSlots: number;
    citedClaimSlots: number;
    uncitedClaimSlots: number;
    removedInvalidIds: number;
  };
  workflowSummary?: WorkflowSummary;
  dataAvailability: Record<string, DataStatus>;
  warnings: string[];
  errors: Array<{ node: string; message: string }>;
  generatedBy?: {
    llmProvider: string;
    model: string;
    fastModel?: string;
    financialDataProvider: string;
    webResearchProvider: string;
  };
  createdAt: string;
}

export interface ResearchListItem {
  id: string;
  symbol: string;
  companyName: string | null;
  researchQuestion: string;
  status: ResearchStatus;
  error: string | null;
  llmModel: string | null;
  durationMs: number | null;
  createdAt: string;
  updatedAt: string;
  overallStance: OverallStance | null;
  confidence: { level: string; score: number; explanation?: string } | null;
}

export interface ResearchListResponse {
  items: ResearchListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ResearchStatusResponse {
  id: string;
  symbol: string;
  status: ResearchStatus;
  nodeStatus: Partial<Record<NodeName, NodeRunStatus>>;
  error: string | null;
  workflowErrors: Array<{ node: string; message: string; recoverable?: boolean; at?: string }>;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResearchDocument {
  id: string;
  symbol: string;
  companyName: string | null;
  researchQuestion: string;
  status: ResearchStatus;
  nodeStatus: Partial<Record<NodeName, NodeRunStatus>>;
  error: string | null;
  workflowErrors: Array<{ node: string; message: string }>;
  llmModel: string | null;
  durationMs: number | null;
  finalReport: FinalReport | null;
  workflowSummary?: WorkflowSummary | null;
  financialData?: {
    quarterlyIncomeStatements?: DataResult<IncomeStatement[]>;
    quarterlyBalanceSheets?: DataResult<BalanceSheet[]>;
    quarterlyCashFlowStatements?: DataResult<CashFlowStatement[]>;
    recoveredData?: {
      triggered: boolean;
      recoveredMetrics: RecoveredMetric[];
      rejectedCandidates: Array<{ metric: string; reason: string; sourceUrl: string }>;
    };
  } | null;
  sources: SourceReference[];
  dataAvailability: Record<string, DataStatus>;
  createdAt: string;
  updatedAt: string;
}

export interface StartResearchAsyncResponse {
  id: string;
  symbol: string;
  companyName: string | null;
  question: string;
  status: ResearchStatus;
  statusUrl: string;
  reportUrl: string;
}

