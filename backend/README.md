# VerdictAI Backend

Multi-agent AI financial research backend built with **TypeScript**, **Express.js**, **LangChain.js**, **LangGraph.js**, **Groq**, **Financial Modeling Prep (FMP)**, **Tavily**, **Zod**, and **MongoDB / Mongoose**.

---

## Architecture & Workflow

```
POST /api/research
       │
       ▼
  collect_data   (FMP profile, quote, prices, statements, ratios + Tavily news/industry/competitors)
       │
       ▼
 research_agent  (neutral analyst: organizes retrieved facts & web developments)
     /   \
    ▼     ▼
bull_agent bear_agent   (parallel LangGraph branch)
    \     /
     ▼   ▼
 arbiter_agent   (independent judge: weighs evidence, reconciles conflicts, sets confidence)
       │
       ▼
  final_report   (deterministic assembly separating retrieved facts from AI interpretation)
       │
       ▼
    MongoDB
```

---

## Module Overview

| Folder | Purpose |
| --- | --- |
| `src/config/` | `env.ts` (Zod startup validation), `database.ts` (Mongoose connection & health ping), `groq.ts` (central `groq-sdk` + `ChatGroq` model factory). |
| `src/services/` | `financial.service.ts` (FMP stable API + normalizers + deterministic calculations), `news.service.ts` (Tavily multi-query research + deduplication), `company.service.ts` (combines FMP + Tavily into a `ResearchContext`), `report.service.ts` (deterministic final report builder), `research.service.ts` (API ↔ LangGraph ↔ MongoDB orchestration). |
| `src/agents/` | `base.agent.ts` (shared factory with input/output Zod validation & citation sanitization), `research.agent.ts`, `bull.agent.ts`, `bear.agent.ts`, `arbiter.agent.ts`. |
| `src/prompts/` | Dedicated prompt modules separated from agent code (`shared.prompt.ts`, `research.prompt.ts`, `bull.prompt.ts`, `bear.prompt.ts`, `arbiter.prompt.ts`). |
| `src/graph/` | `state.ts` (typed LangGraph `Annotation.Root` with reducers for parallel writes), `nodes.ts` (fault-tolerant node wrappers), `research.graph.ts` (compiled `StateGraph` + streaming runner). |
| `src/models/` | `research.model.ts` (Mongoose schema, indexes, and JSON serialization). |
| `src/schemas/` | `research.schema.ts` (REST request validation), `agent.schema.ts` (structured agent outputs), `agentInput.schema.ts` (agent input contracts). |
| `src/routes/` & `src/controllers/` | Express routers and controllers for `/api/health`, `/api/market/:symbol`, and `/api/research`. |
| `src/middleware/` | `validate.middleware.ts` (Zod request validator) and `error.middleware.ts` (centralized JSON error handler). |
| `src/utils/` | `llm.ts` (structured output via tool calling with JSON-mode + repair fallback), `http.ts` (axios + retry/backoff + error classification), `cache.ts` (in-memory TTL cache for FMP quota), `citations.ts`, `normalize.ts`, `promptContext.ts`, `logger.ts`, `errors.ts`. |

---

## Setup & Startup

### 1. Prerequisites
- **Node.js 20+**
- **MongoDB Atlas** (or a local MongoDB instance)
- API keys for **Groq**, **Financial Modeling Prep (FMP)**, and **Tavily**

### 2. Install dependencies
```bash
cd backend
npm install
```

### 3. Configure environment variables
Copy `.env.example` to `.env` and fill in your credentials:
```bash
cp .env.example .env
```

Required variables:
- `GROQ_API_KEY` – Groq API key
- `GROQ_MODEL` – Arbiter model (defaults to `openai/gpt-oss-120b`)
- `GROQ_MODEL_FAST` – Fast model for Research, Bull, and Bear agents (defaults to `openai/gpt-oss-20b`)
- `GROQ_MODEL_FALLBACK` – Optional explicit fallback model if a primary model is unavailable (e.g. `qwen/qwen3.8-27b`)
- `GROQ_MAX_RETRIES` – Retry cap on 429/5xx/timeouts (default `4`)
- `GROQ_RETRY_BASE_DELAY_MS` – Exponential backoff base delay in ms (default `2500`)
- `GROQ_MAX_CONCURRENCY` – Max concurrent Groq calls (default `1` on free tier to avoid 8,000 TPM collisions; `2+` on paid tiers)
- `TAVILY_API_KEY` – Tavily Search API key
- `MONGODB_URI` – MongoDB Atlas or local connection string

Financial data provider variables:
- `YFINANCE_ENABLED=true` – Enables the Python `yfinance` microservice
- `YFINANCE_SERVICE_URL=http://127.0.0.1:8001` – Base URL of `yfinance-service`
- `FMP_API_KEY` – Financial Modeling Prep API key (primary for US stocks)
- `FMP_PLAN=free` – `free` caps FMP statements to 5 annual periods and immediately falls back to `yfinance` for quarterly statements
- `EODHD_API_KEY` – EOD Historical Data API token (optional fallback for India & international stocks; skipped gracefully if omitted)

### 4. Install and start the Python `yfinance` microservice
The Node.js backend communicates with `../yfinance-service` over HTTP (`/api/v1/profile/{symbol}`, `/api/v1/history/{symbol}`, `/api/v1/statements/{symbol}`, `/api/v1/actions/{symbol}`).

```bash
cd ../yfinance-service
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn main:app --host 127.0.0.1 --port 8001
```
Verify it is healthy:
```bash
curl http://127.0.0.1:8001/health
```

### 5. Run the Node.js backend
```bash
cd ../backend

# Development (auto-reload)
npm run dev

# Production build & start
npm run build
npm start
```

---

## Multi-Provider Financial Data Routing

| Market | Example Symbols | Primary | Fallback |
| --- | --- | --- | --- |
| India (`IN`) | `RELIANCE.NS`, `TCS.NS`, `INFY.NS` | `yfinance` | `EODHD` |
| USA (`US`) | `NVDA`, `AAPL`, `BRK.B` | `FMP` | `yfinance` |
| Other (`OTHER`) | `7203.T` (Toyota) | `yfinance` | `EODHD` |

- Fallback happens **per dataset** only when the primary provider fails or does not supply that dataset.
- Every dataset records its provider, endpoint, and retrieval timestamp, and never replaces missing values with `0`.
- Currencies and annual vs. quarterly frequencies are preserved and never silently mixed.

### Known Provider Limitations
- **yfinance**: Free and covers global markets (NSE, BSE, US, TSE, etc.), including 5+ years of daily OHLCV, dividends, and splits. However, Yahoo Finance typically limits financial statements to **4–5 annual periods** and **4–5 quarterly periods** (occasionally 6–7), and can temporarily rate-limit bursts.
- **Financial Modeling Prep (FMP)**: Strong structured US data via `/stable/*`, but the free tier is capped at **~250 requests/day**, **5 annual periods**, limited quarterly/international coverage, and restricts several endpoints (`HTTP 402/403` -> reported as `subscription_restricted`).
- **EODHD**: Broad international exchange coverage (`.NSE`, `.TSE`, `.US`), but the free plan has strict daily call limits (~20/day) and restricts `/fundamentals` (statements & profile) to paid plans (`subscription_restricted`).

---

## Coverage Testing

Run the multi-provider coverage comparison across `RELIANCE.NS`, `TCS.NS`, `INFY.NS`, `NVDA`, `AAPL`, and `7203.T`:
```bash
cd backend
npm run check:coverage
```
This prints a readable console summary and writes the full JSON report to `backend/reports/provider-coverage-report.json`.

---

## REST API Endpoints

### `GET /api/health`
Returns server uptime, MongoDB connectivity + ping latency, configured LLM model, and provider status.

### `GET /api/market/:symbol`
Retrieves company profile, current quote, and 1-year price performance from FMP (e.g. `GET /api/market/NVDA`).

### `POST /api/research`
Runs the full multi-agent research workflow and saves the report in MongoDB.

```json
{
  "symbol": "NVDA",
  "question": "Is NVIDIA's growth sustainable?"
}
```
- `question` is optional (uses a default comprehensive investment question if omitted).
- Pass `"async": true` to return `202 Accepted` immediately with `{ id, statusUrl, reportUrl }` and poll `GET /api/research/:id/status`.

### `GET /api/research`
Lists previous reports ordered by `createdAt` descending. Supports query params: `page`, `limit`, `symbol`, `status`.

### `GET /api/research/:id`
Retrieves the complete persisted research document (retrieved facts, agent analyses, final report, and sources).

### `GET /api/research/:id/status`
Lightweight status and per-node progress endpoint for polling.

---

## Testing

### Automated offline suite (unit + LangGraph + Express/MongoDB)
```bash
npm test
```
Requires a running local MongoDB (or `MONGODB_URI` pointing to a test database). Does not spend external API credits.

### Live provider & end-to-end checks (requires real keys in `.env`)
```bash
npm run check:groq
npm run check:fmp -- NVDA
npm run check:tavily -- NVDA "NVIDIA" "Is growth sustainable?"
npm run check:agents -- NVDA "Is NVIDIA's growth sustainable?"
npm run check:workflow -- NVDA "Is NVIDIA's growth sustainable?"
npm run test:integration
```

### FMP Free Plan Notes
- Uses FMP's current `/stable/*` endpoints (`profile`, `quote`, `historical-price-eod/light`, `income-statement`, `balance-sheet-statement`, `cash-flow-statement`, `key-metrics`, `ratios`).
- The FMP free tier allows ~250 requests/day, up to 5 annual statement periods, and a subset of US symbols. Any endpoint or symbol restricted by your FMP plan is marked `unavailable` with the provider's reason rather than fabricating values or crashing the workflow.

