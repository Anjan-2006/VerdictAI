import type {
  ApiErrorEnvelope,
  HealthData,
  MarketOverview,
  ResearchDocument,
  ResearchListItem,
  ResearchListResponse,
  ResearchStatus,
  ResearchStatusResponse,
  StartResearchAsyncResponse,
} from "../types/api";

/**
 * Centralized API client for the VerdictAI Express backend.
 * Uses relative `/api/...` in dev (proxied via Vite to the backend to avoid CORS issues),
 * or an explicit `VITE_API_BASE_URL` when deployed separately.
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") || "";

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Array<{ path: string; message: string }>;

  constructor(message: string, status: number, code = "REQUEST_FAILED", details?: Array<{ path: string; message: string }>) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError(
      `Cannot reach the VerdictAI backend${API_BASE ? ` at ${API_BASE}` : ""}. Make sure the backend server is running.`,
      0,
      "NETWORK_ERROR",
    );
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new ApiClientError(`Server returned an unreadable response (HTTP ${res.status}).`, res.status, "INVALID_RESPONSE");
  }

  if (!res.ok) {
    const errBody = json as Partial<ApiErrorEnvelope>;
    throw new ApiClientError(
      errBody.error?.message || `Request failed with HTTP ${res.status}`,
      res.status,
      errBody.error?.code || "HTTP_ERROR",
      errBody.error?.details,
    );
  }

  return json as T;
}

export const api = {
  getBaseUrl(): string {
    return API_BASE;
  },

  async getHealth(): Promise<HealthData> {
    const res = await request<{ success: boolean; data: HealthData }>("/api/health");
    return res.data;
  },

  async getMarketOverview(symbol: string): Promise<MarketOverview> {
    const res = await request<{ success: boolean; data: MarketOverview }>(
      `/api/market/${encodeURIComponent(symbol.trim().toUpperCase())}`,
    );
    return res.data;
  },

  async startResearch(payload: { symbol: string; question: string }): Promise<StartResearchAsyncResponse> {
    const res = await request<{ success: boolean; data: StartResearchAsyncResponse }>("/api/research", {
      method: "POST",
      body: JSON.stringify({
        symbol: payload.symbol.trim().toUpperCase(),
        question: payload.question.trim(),
        async: true,
      }),
    });
    return res.data;
  },

  async listResearch(params?: {
    page?: number;
    limit?: number;
    symbol?: string;
    status?: ResearchStatus | "";
  }): Promise<ResearchListResponse> {
    const qs = new URLSearchParams();
    if (params?.page) qs.set("page", String(params.page));
    if (params?.limit) qs.set("limit", String(params.limit));
    if (params?.symbol?.trim()) qs.set("symbol", params.symbol.trim().toUpperCase());
    if (params?.status) qs.set("status", params.status);
    const query = qs.toString() ? `?${qs.toString()}` : "";
    const res = await request<{
      success: boolean;
      data: ResearchListItem[];
      pagination: ResearchListResponse["pagination"];
    }>(`/api/research${query}`);
    return { items: res.data, pagination: res.pagination };
  },

  async getResearch(id: string): Promise<ResearchDocument> {
    const res = await request<{ success: boolean; data: ResearchDocument }>(`/api/research/${encodeURIComponent(id)}`);
    return res.data;
  },

  async getResearchStatus(id: string): Promise<ResearchStatusResponse> {
    const res = await request<{ success: boolean; data: ResearchStatusResponse }>(
      `/api/research/${encodeURIComponent(id)}/status`,
    );
    return res.data;
  },

  async deleteResearch(id: string): Promise<{ deleted: boolean; id: string; symbol: string }> {
    const res = await request<{ success: boolean; data: { deleted: boolean; id: string; symbol: string } }>(
      `/api/research/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    return res.data;
  },

  /**
   * Report-specific AI Assistant endpoint (requires backend POST /api/research/:id/chat).
   * Never simulates or fabricates AI responses if the backend endpoint is not yet implemented.
   */
  async askReportAssistant(
    id: string,
    payload: { message: string; history: Array<{ role: "user" | "assistant"; content: string }> },
  ): Promise<{ reply: string; citations?: string[]; model?: string }> {
    const res = await request<{ success: boolean; data: { reply: string; citations?: string[]; model?: string } }>(
      `/api/research/${encodeURIComponent(id)}/chat`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
    return res.data;
  },
};

