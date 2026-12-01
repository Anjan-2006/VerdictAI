# VerdictAI

VerdictAI is a full-stack multi-agent equity research platform. Given a stock ticker (US, Indian NSE/BSE, or global exchanges) and an investment question, it retrieves structured financial statements and recent web research, runs four specialized AI agents (Research, Bull, Bear, and Arbiter) via LangGraph and Groq, persists the cited report to MongoDB, and lets users inspect, export to PDF, and ask grounded follow-up questions about the report.

All outputs are informational research only and do not constitute financial advice.

---

## Architecture

VerdictAI is organized into three services:

```
+-----------------------------------+
| Frontend (React + Vite + Tailwind)|  Web Application (proxies /api -> Backend)
+-----------------+-----------------+
                  | REST API (/api/*)
                  v
+-----------------------------------+       +-----------------------------------+
| Backend (Node + Express + TS)     | ----> | yfinance-service (Python FastAPI) |
| - LangGraph 4-agent workflow      |       | Market Data Microservice          |
| - Multi-provider financial router |       +-----------------------------------+
| - Filing PDF recovery layer       |
| - Report-grounded AI chat         | ----> Groq API (LLM inference)
| - MongoDB / Mongoose              | ----> Tavily API (web & filing search)
+-----------------------------------+ ----> FMP / EODHD APIs (financial data)
```

---

## How Everything Works

### 1. Request Handling and Asynchronous Execution
1. A user submits a stock ticker and an investment question from the **New Analysis** page (`POST /api/research`).
2. The Express backend validates the payload with Zod, creates a MongoDB `Research` document with `status: "queued"`, and immediately returns HTTP `202 Accepted` with the document `id`.
3. In the background, the backend invokes the compiled LangGraph workflow while updating the MongoDB document at every stage (`data_collection` -> `research` -> `debate` -> `arbiter` -> `completed`, `partial`, or `failed`).
4. The frontend redirects to `/research/:id/progress` and polls `GET /api/research/:id/status` until the run reaches a terminal state, then opens `/research/:id`.

### 2. Multi-Provider Financial Data Collection
The financial service fetches 12 structured datasets (profile, quote, daily price history, annual and quarterly income statements, balance sheets, cash flows, key metrics, financial ratios, and dividends):
- **Market Detection and Routing:**
  - Indian tickers (`.NS`, `.BO`): routes to `yfinance-service` first, falling back to `EODHD`.
  - US tickers: routes to `FMP` first, falling back to `yfinance-service` (and automatically falling back to `yfinance-service` for quarterly statements on the FMP free tier).
  - Other global exchanges: routes to `yfinance-service` first, falling back to `EODHD`.
- **Normalization and Computed Metrics:** Provider responses are normalized into one canonical schema. The backend computes derived metrics (YoY revenue growth, gross/operating/net margins, free cash flow margin, debt-to-equity, 1-year return, and max 1-year drawdown) directly from retrieved statements and preserves original reporting currencies without silent conversion.
- **Dataset IDs:** Each retrieved dataset receives a deterministic citation ID (`F1` through `F12`) and an availability status (`available`, `unavailable`, or `restricted`).

### 3. Financial Data Recovery Layer (Official Filing PDFs)
When primary APIs return missing critical datasets (for example, quarterly cash flow statements that Yahoo Finance does not publish for many Indian equities):
1. The recovery service detects the specific missing metrics.
2. It queries Tavily for official investor relations pages, quarterly earnings releases, and exchange filings (PDFs and official disclosures).
3. Candidate PDFs are downloaded and parsed with `pdf-parse`.
4. Verified figures are extracted while preserving their exact reporting period, currency, unit (e.g., INR crore), consolidation basis (consolidated vs. standalone), and frequency flag (explicitly marking half-year/nine-month cumulative cash flows so they are never mislabeled as single-quarter numbers).
5. Every metric is tagged with its provenance (`primary_api`, `tavily_verified`, `estimated`, or `unavailable`) and surfaced in the report's **Data Quality and Provenance** table.

### 4. Web Research Layer
In parallel with financial data collection, the web research service runs targeted Tavily queries covering recent earnings, business news, competitive dynamics, industry outlook, and risk factors. Results are deduplicated, cleaned, and assigned web citation IDs (`S1`, `S2`, ...).

### 5. LangGraph Four-Agent Orchestration
Once financial data and web sources are stored in graph state, four specialized agents run sequentially/structured via LangGraph and Groq:

```
data_collection (Financial APIs + PDF Recovery + Tavily Web Research)
        |
        v
   research_agent  (synthesizes raw facts + web sources -> structured findings)
        |
        +-------------------+
        |                   |
        v                   v
    bull_agent          bear_agent   (independent opposing theses; staggered when concurrency=1)
        |                   |
        +-------------------+
                  |
                  v
            arbiter_agent            (weighs Bull vs. Bear -> final verdict + confidence 0-100)
                  |
                  v
         citation_audit + report_builder -> saved to MongoDB
```

- **Research Agent (`GROQ_MODEL_FAST`):** Produces the company overview, financial performance commentary, highlighted decision metrics, evidence-backed key findings, recent developments, and explicit data gaps.
- **Bull Agent (`GROQ_MODEL_FAST`):** Receives the financial facts, web sources, and Research Agent output to construct the strongest evidence-backed bullish thesis, ranked arguments, growth opportunities, competitive advantages, and key assumptions.
- **Bear Agent (`GROQ_MODEL_FAST`):** Receives the same underlying facts and Research output to construct the strongest bearish thesis, risk-weighted arguments, competitive threats, market/structural risks, and challenged assumptions.
- **Arbiter Agent (`GROQ_MODEL`):** Runs only if both Bull and Bear succeed. Evaluates conflicting claims side by side, identifies the strongest argument on each side, lists key factors to monitor, assesses evidence quality, assigns a stance (`bullish`, `cautiously_positive`, `neutral`, `cautiously_negative`, `bearish`) with a `0-100` confidence score, and writes a direct answer to the user's research question.
- **Reliability Controls:** Every agent output is validated against a strict Zod JSON schema. If a model returns malformed JSON, a compact JSON-repair pass fixes it. A concurrency gate (`GROQ_MAX_CONCURRENCY`) and `retry-after` exponential backoff prevent `429` rate-limit failures. If an upstream stage fails, completed sections are preserved with `status: "partial"`.

### 6. Citation Auditing and Verifiable Public Links
- Before persisting the final report, the citation auditor inspects every `sourceIds` array across Research, Bull, Bear, and Arbiter outputs. Any ID not present in the actual `F*` or `S*` source registry is stripped, and exact coverage metrics (`citedClaimSlots / totalClaimSlots`, `removedInvalidIds`) are recorded.
- Because `yfinance-service` and key-gated FMP endpoints are internal APIs rather than human-readable pages, the frontend and PDF exporter resolve financial citations (`F1`–`F12`) to the corresponding public Yahoo Finance verification pages (`/profile/`, `/financials/`, `/balance-sheet/`, `/cash-flow/`, `/key-statistics/`, `/history/`), while keeping all external web/filing URLs intact.

### 7. Grounded AI Report Assistant
- On any completed report page, clicking **Ask AI** opens a sticky, draggable/resizable chat panel alongside the report.
- Sending a question calls `POST /api/research/:id/chat` with the message and recent conversation history.
- The backend builds a compact context containing only that report's Arbiter verdict, financial facts, recovered metrics, Research/Bull/Bear summaries, and full `F*`/`S*` source registry.
- Inference uses `GROQ_API_KEY_1` (falling back to `GROQ_API_KEY`) so follow-up questions do not consume the main research key's rate limit.
- The assistant is instructed to answer strictly from the report and cite `[F*]` / `[S*]` inline. The frontend parses those tags into clickable inline pills and renders a **Cited sources** list linking directly to the report section and the public verification page.

### 8. Client-Side PDF Export
- Clicking **Download PDF** builds a multi-page research report in the browser using `jspdf` and `jspdf-autotable`.
- All text is passed through a WinAnsi normalizer (`pdfSafe`) that converts non-Latin-1 Unicode characters (such as currency symbols, non-breaking hyphens, smart quotes, and em-dashes) into clean ASCII so Helvetica spacing and line wrapping remain consistent across all pages.

---

## End-to-End Example Workflow

Below is a complete trace of a real analysis request from submission through follow-up Q&A.

### Step 1: User Starts an Analysis
- On the **New Analysis** page, the user selects **Tata Consultancy Services Limited (`TCS.NS`)** from the autocomplete directory and enters:
  > "Is Tata Consultancy Services (TCS) a strong long-term investment over the next five years? Analyze its revenue growth, profitability, cash flow, financial health, AI-driven opportunities, global IT demand, competitive position, valuation and major risks."
- The frontend sends `POST /api/research` with `{ "symbol": "TCS.NS", "question": "..." }`.
- The backend creates a MongoDB record (`status: "queued"`) and returns `202 Accepted` with `{ "id": "<report-id>", "status": "queued" }`.

### Step 2: Live Progress and Data Collection (`status: "data_collection"`)
- The frontend navigates to `/research/<report-id>/progress` and polls `GET /api/research/<report-id>/status`.
- The provider router detects `.NS` (NSE India) and queries `yfinance-service` for `TCS.NS`:
  - Retrieves profile (`F1`), quote (`F2`), historical prices (`F3`), annual & quarterly income statements (`F4`, `F5`), balance sheets (`F6`, `F7`), cash flows (`F8`, `F9`), key metrics (`F10`), ratios (`F11`), and dividends (`F12`).
  - Computes derived metrics in INR (e.g., revenue growth YoY, operating margin, net margin, free cash flow margin, debt-to-equity, 1Y return, and 1Y max drawdown).
  - If a dataset such as quarterly cash flow is unavailable from the primary API (as commonly occurs for Indian stocks like `RELIANCE.NS`), the **Financial Data Recovery Layer** searches official investor relations filings via Tavily, parses the official PDF statement, and records recovered metrics with `provenance: "tavily_verified"` and explicit cumulative/period tags.
- In parallel, Tavily retrieves recent TCS earnings call highlights, financial press coverage, and IT industry outlook reports, indexing them as `S1` through `S18`.

### Step 3: Multi-Agent Synthesis and Debate
1. **Research stage (`status: "research"`):** Research Agent synthesizes `F1`–`F12` and `S1`–`S18` into structured company overview, financial commentary, key evidence-backed findings, recent developments, and noted data gaps.
2. **Debate stage (`status: "debate"`):**
   - Bull Agent builds the optimistic case (strong operating/net margins `[F4, F10]`, low leverage `[F6]`, robust free cash flow `[F8]`, AI/cloud platform adoption `[S8, S12, S14]`).
   - Bear Agent builds the opposing case (modest 4.6% YoY revenue growth `[F4]`, margin compression risks from global IT spending pressure `[S4, S12]`, valuation sensitivity `[F11]`).
3. **Arbiter stage (`status: "arbiter"`):**
   - Arbiter evaluates both theses, builds the Bull vs. Bear disagreement matrix, and issues a final verdict (for example: `Cautiously positive`, `70/100 confidence`, with a direct answer to the 5-year investment question and key factors to monitor).

### Step 4: Citation Audit and Persistence (`status: "completed"`)
- The citation auditor verifies every `sourceIds` reference across all agents (e.g., `53/53 claims cited, 0 invalid IDs stripped`).
- The assembled `finalReport` is saved to MongoDB with `status: "completed"` and total runtime metadata.

### Step 5: Report Review, Verification, PDF Export, and AI Chat
- The progress page detects `status: "completed"` and redirects to `/research/<report-id>`.
- The user reviews the Arbiter verdict, switches financial tables between **Annual** and **Quarterly**, inspects interactive revenue/net income and cash flow charts, and reads the Bull, Bear, and Arbiter analyses.
- Clicking any inline citation pill (e.g. `[F4]` or `[S12]`) scrolls to and highlights that source in **Citations and sources**; clicking the source link opens either the original article/filing or the corresponding public Yahoo Finance verification page (`finance.yahoo.com/quote/TCS.NS/financials/`).
- Clicking **Download PDF** exports a formatted, readable multi-page PDF with all tables, verdict, debate summaries, and verification links.
- Clicking **Ask AI** opens the side-by-side chat panel. When the user asks `"Why did the Arbiter give this verdict?"`, `POST /api/research/<report-id>/chat` answers strictly from the saved TCS report using `GROQ_API_KEY_1`, citing `[F4]`, `[F8]`, `[F10]`, and `[S12]` inline along with clickable source links at the bottom of the reply.

---

## Frontend Workspace

- **Dashboard:** Workspace overview showing active analyses, recently viewed reports, bookmarked reports, and research activity summary.
- **New Analysis:** Curated US and Indian company autocomplete plus custom ticker input and investment question presets.
- **Live Progress Tracking:** Polls backend workflow stages (`queued` -> `data_collection` -> `research` -> `debate` -> `arbiter` -> `completed`) in real time.
- **Research Library:** Searchable, filterable archive of all persisted MongoDB reports by ticker, status, verdict, and bookmark state.
- **Report View:** Executive summary, key metrics strip, Arbiter verdict callout, interactive annual/quarterly financial tables and Recharts visualizations, Research/Bull/Bear/Arbiter analyses, verifiable Citations, Data Quality & Provenance table, sticky Table of Contents, side-by-side resizable AI Report Assistant, PDF export, and light/dark theme toggle.

---

## Project Structure

```
.
├── backend/
│   ├── src/
│   │   ├── agents/           # Research, Bull, Bear, Arbiter agents + shared helpers
│   │   ├── config/           # Env validation (Zod), MongoDB, Groq clients
│   │   ├── controllers/      # Express request handlers
│   │   ├── graph/            # LangGraph state definition and workflow nodes
│   │   ├── middleware/       # Validation and centralized error handling
│   │   ├── models/           # Mongoose Research schema
│   │   ├── providers/        # FMP, yfinance, EODHD providers and market router
│   │   ├── routes/           # /api/health and /api/research routes
│   │   ├── schemas/          # Zod schemas for API inputs and LLM outputs
│   │   ├── services/         # Financial, web research, PDF recovery, report builder, chat
│   │   └── utils/            # Citations, LLM retry/JSON repair, currency/metrics, logging
│   ├── scripts/              # Live API and workflow verification scripts
│   ├── tests/                # Vitest unit and route tests
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── layout/       # Persistent sidebar AppShell
│   │   │   ├── report/       # Financial charts/tables, Debate/Arbiter, Sources, Chat panel
│   │   │   └── ui/           # BrandLogo, CompanyLogo, CompanyAutocomplete, Primitives, Toast
│   │   ├── data/             # Curated company directory for autocomplete
│   │   ├── hooks/            # Theme persistence hook
│   │   ├── pages/            # Dashboard, NewAnalysis, Progress, Library, Report
│   │   ├── services/         # Typed API client
│   │   ├── types/            # TypeScript contracts matching backend responses
│   │   └── utils/            # Formatters, PDF export, verifiable source link resolver, local store
│   └── .env.example
├── yfinance-service/
│   ├── main.py               # FastAPI microservice exposing normalized Yahoo Finance endpoints
│   └── requirements.txt
└── README.md
```

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router 7, Recharts, Lucide React, jsPDF, jspdf-autotable
- **Backend:** Node.js (>= 20), Express 5, TypeScript, LangGraph, LangChain, Groq SDK, Mongoose (MongoDB), Zod, Axios, pdf-parse, Pino, Vitest, Supertest
- **Financial Data Microservice:** Python 3, FastAPI, Uvicorn, yfinance, Pandas

---

## Prerequisites

- Node.js 20 or higher
- Python 3.10 or higher
- MongoDB database (MongoDB Atlas or self-hosted instance)
- API keys:
  - Groq API key (required; optional second key `GROQ_API_KEY_1` for report chat)
  - Tavily API key (required for web research and filing recovery)
  - Financial Modeling Prep (FMP) API key (optional; recommended for US equities)
  - EODHD API key (optional; global fallback)

---

## Configuration

### 1. Backend Environment
Copy `backend/.env.example` to `backend/.env` and fill in your credentials:

```bash
cp backend/.env.example backend/.env
```

Key variables in `backend/.env`:

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | Backend HTTP server port | `5000` |
| `MONGODB_URI` | MongoDB connection string | Required |
| `GROQ_API_KEY` | Primary Groq key for multi-agent research runs | Required |
| `GROQ_API_KEY_1` | Optional separate Groq key dedicated to report chat | Falls back to `GROQ_API_KEY` |
| `GROQ_MODEL` | Model for the Arbiter agent | `openai/gpt-oss-120b` |
| `GROQ_MODEL_FAST` | Model for Research, Bull, Bear, and chat | `openai/gpt-oss-20b` |
| `GROQ_MAX_CONCURRENCY` | Max parallel Groq requests (`1` recommended on free tier) | `1` |
| `YFINANCE_ENABLED` | Enable the Python `yfinance` microservice | `true` |
| `YFINANCE_SERVICE_URL` | Base URL for `yfinance-service` (e.g. `<yfinance-service-url>`) | Configured per environment |
| `FMP_API_KEY` | Financial Modeling Prep key for US stocks | Optional |
| `FMP_PLAN` | `free` or `paid` | `free` |
| `EODHD_API_KEY` | EOD Historical Data key for global fallback | Optional |
| `TAVILY_API_KEY` | Tavily web search key | Required |
| `CORS_ORIGIN` | Allowed frontend origin(s) for cross-origin requests | `*` |

### 2. Frontend Environment
Configure the API target depending on how the frontend is served:
- When using a reverse proxy (or the Vite `/api` proxy), leave `VITE_API_BASE_URL` unset and point the proxy (`VITE_PROXY_TARGET`) to your backend server URL.
- When serving the frontend independently from the backend, set `VITE_API_BASE_URL=<backend-url>` in `frontend/.env`.

---

## Running the Services

Each service runs independently and can be started in development or production mode.

### 1. Python `yfinance` Microservice
```bash
cd yfinance-service
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8001
```

### 2. Backend API Server
Development mode:
```bash
cd backend
npm install
npm run dev
```

Production build:
```bash
cd backend
npm install
npm run build
npm start
```

### 3. Frontend Web Application
Development mode:
```bash
cd frontend
npm install
npm run dev
```

Production build:
```bash
cd frontend
npm install
npm run build
npm run preview
```

Access the application at your configured frontend server URL (`<frontend-url>`).

---

## API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service health and database/model status |
| `POST` | `/api/research` | Start a new multi-agent research run (`{ "symbol": "TCS.NS", "question": "..." }`) |
| `GET` | `/api/research` | List persisted research reports (supports `page`, `limit`, `symbol`, `status`) |
| `GET` | `/api/research/:id` | Fetch a full research document and final report |
| `GET` | `/api/research/:id/status` | Poll real-time workflow stage and agent progress |
| `POST` | `/api/research/:id/chat` | Ask a grounded follow-up question about a completed report (`{ "message": "...", "history": [...] }`) |
| `DELETE` | `/api/research/:id` | Permanently delete a persisted research report |

---

## Testing & Verification

### Backend Unit & Route Tests
```bash
cd backend
npm run typecheck
npm test
```

### Live Connectivity Checks (Backend)
```bash
cd backend
npm run check:groq
npm run check:fmp
npm run check:tavily
npm run check:coverage
npm run check:workflow
```

### Frontend Typecheck & Production Build
```bash
cd frontend
npm run typecheck
npm run build
```

