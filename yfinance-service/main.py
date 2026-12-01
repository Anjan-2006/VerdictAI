"""
VerdictAI yfinance Microservice (FastAPI)

Lightweight HTTP service that wraps the Python `yfinance` library so the
Node.js/TypeScript backend can retrieve Indian, US, and international market
data in a standardized, null-safe JSON format.

Design rules:
- Never fabricate missing values or replace NaN with 0 (always return null).
- Preserve reporting period, fiscal year, currency, units ("absolute"),
  annual vs quarterly frequency, and retrieval timestamp.
- Cache responses in-memory with a TTL and bound concurrency to stay polite
  to Yahoo Finance rate limits.
"""

from __future__ import annotations

import asyncio
import logging
import math
import time
from datetime import datetime, timezone
from typing import Any, Literal

import pandas as pd
import yfinance as yf
from fastapi import FastAPI, HTTPException, Query

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [yfinance-service] %(message)s")
logger = logging.getLogger("yfinance-service")

app = FastAPI(title="VerdictAI yfinance Service", version="1.0.0")

# Bound concurrent Yahoo Finance fetches so bursts don't trigger 429s.
FETCH_SEMAPHORE = asyncio.Semaphore(4)
CACHE_TTL_SECONDS = 600
_cache: dict[str, tuple[float, Any]] = {}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def cache_get(key: str) -> Any | None:
    entry = _cache.get(key)
    if not entry:
        return None
    expires_at, value = entry
    if time.monotonic() > expires_at:
        _cache.pop(key, None)
        return None
    return value


def cache_set(key: str, value: Any, ttl: int = CACHE_TTL_SECONDS) -> None:
    if len(_cache) >= 500:
        oldest = next(iter(_cache))
        _cache.pop(oldest, None)
    _cache[key] = (time.monotonic() + ttl, value)


def clean_float(val: Any) -> float | None:
    if val is None:
        return None
    try:
        num = float(val)
        return None if (math.isnan(num) or math.isinf(num)) else num
    except (TypeError, ValueError):
        return None


def clean_int(val: Any) -> int | None:
    num = clean_float(val)
    return int(round(num)) if num is not None else None


def clean_str(val: Any) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    return s if s else None


def pick_row_value(df: pd.DataFrame, col: Any, candidates: list[str]) -> float | None:
    """Finds the first matching row label (case-insensitive) in a yfinance statement DataFrame."""
    if df is None or df.empty:
        return None
    index_map = {str(idx).strip().lower(): idx for idx in df.index}
    for name in candidates:
        key = name.lower()
        if key in index_map:
            return clean_float(df.at[index_map[key], col])
    return None


def classify_error(err: Exception) -> HTTPException:
    msg = str(err)
    lower = msg.lower()
    if "429" in lower or "too many requests" in lower or "rate limit" in lower:
        return HTTPException(status_code=429, detail=f"Yahoo Finance rate limit: {msg[:250]}")
    if "404" in lower or "not found" in lower or "no data found" in lower or "delisted" in lower:
        return HTTPException(status_code=404, detail=f"Symbol not found in yfinance: {msg[:250]}")
    return HTTPException(status_code=502, detail=f"yfinance upstream error: {msg[:250]}")


def _fetch_profile_sync(symbol: str) -> dict[str, Any]:
    ticker = yf.Ticker(symbol)
    info = ticker.info or {}
    # yfinance returns a sparse dict like {"trailingPegRatio": None} for invalid symbols
    has_identity = any(info.get(k) for k in ("longName", "shortName", "regularMarketPrice", "currentPrice", "previousClose", "marketCap"))
    if not has_identity:
        raise ValueError(f"No data found for symbol {symbol}")

    officers = info.get("companyOfficers") or []
    ceo = None
    for officer in officers:
        if isinstance(officer, dict) and "ceo" in str(officer.get("title", "")).lower():
            ceo = clean_str(officer.get("name"))
            break

    quote_price = clean_float(info.get("currentPrice") or info.get("regularMarketPrice"))
    prev_close = clean_float(info.get("previousClose") or info.get("regularMarketPreviousClose"))
    change = clean_float(info.get("regularMarketChange"))
    if change is None and quote_price is not None and prev_close is not None:
        change = round(quote_price - prev_close, 4)
    change_pct = clean_float(info.get("regularMarketChangePercent"))
    if change_pct is None and change is not None and prev_close not in (None, 0):
        change_pct = round((change / prev_close) * 100.0, 4)

    profile = {
        "symbol": symbol.upper(),
        "companyName": clean_str(info.get("longName") or info.get("shortName")),
        "exchange": clean_str(info.get("exchange") or info.get("fullExchangeName")),
        "currency": clean_str(info.get("currency")),
        "financialCurrency": clean_str(info.get("financialCurrency") or info.get("currency")),
        "sector": clean_str(info.get("sector")),
        "industry": clean_str(info.get("industry")),
        "country": clean_str(info.get("country")),
        "ceo": ceo,
        "website": clean_str(info.get("website")),
        "description": clean_str(info.get("longBusinessSummary")),
        "fullTimeEmployees": clean_int(info.get("fullTimeEmployees")),
        "ipoDate": None,
        "marketCap": clean_float(info.get("marketCap")),
        "beta": clean_float(info.get("beta")),
        "image": None,
        "isEtf": info.get("quoteType") == "ETF" if info.get("quoteType") else None,
        "isActivelyTrading": True if quote_price is not None else None,
    }

    quote = {
        "symbol": symbol.upper(),
        "name": profile["companyName"],
        "price": quote_price,
        "change": change,
        "changePercent": change_pct,
        "open": clean_float(info.get("open") or info.get("regularMarketOpen")),
        "previousClose": prev_close,
        "dayLow": clean_float(info.get("dayLow") or info.get("regularMarketDayLow")),
        "dayHigh": clean_float(info.get("dayHigh") or info.get("regularMarketDayHigh")),
        "yearLow": clean_float(info.get("fiftyTwoWeekLow")),
        "yearHigh": clean_float(info.get("fiftyTwoWeekHigh")),
        "volume": clean_int(info.get("volume") or info.get("regularMarketVolume")),
        "marketCap": clean_float(info.get("marketCap")),
        "priceAvg50": clean_float(info.get("fiftyDayAverage")),
        "priceAvg200": clean_float(info.get("twoHundredDayAverage")),
        "timestamp": utc_now_iso(),
    }

    # Valuation & key ratios reported directly by Yahoo Finance
    ratios = {
        "date": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "fiscalYear": str(datetime.now(timezone.utc).year),
        "grossProfitMargin": clean_float(info.get("grossMargins")),
        "operatingProfitMargin": clean_float(info.get("operatingMargins")),
        "netProfitMargin": clean_float(info.get("profitMargins")),
        "priceToEarnings": clean_float(info.get("trailingPE") or info.get("forwardPE")),
        "priceToBook": clean_float(info.get("priceToBook")),
        "priceToSales": clean_float(info.get("priceToSalesTrailing12Months")),
        "debtToEquity": clean_float(info.get("debtToEquity")) / 100.0 if clean_float(info.get("debtToEquity")) is not None else None,
        "dividendYield": clean_float(info.get("dividendYield")) / 100.0
        if (clean_float(info.get("dividendYield")) or 0) > 1
        else clean_float(info.get("dividendYield")),
    }

    key_metrics = {
        "date": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "fiscalYear": str(datetime.now(timezone.utc).year),
        "marketCap": clean_float(info.get("marketCap")),
        "enterpriseValue": clean_float(info.get("enterpriseValue")),
        "evToSales": clean_float(info.get("enterpriseToRevenue")),
        "evToEbitda": clean_float(info.get("enterpriseToEbitda")),
        "netDebtToEbitda": None,
        "currentRatio": clean_float(info.get("currentRatio")),
        "returnOnEquity": clean_float(info.get("returnOnEquity")),
        "returnOnAssets": clean_float(info.get("returnOnAssets")),
        "returnOnInvestedCapital": None,
        "freeCashFlowYield": None,
        "earningsYield": None,
    }

    return {
        "symbol": symbol.upper(),
        "profile": profile,
        "quote": quote,
        "ratios": ratios,
        "keyMetrics": key_metrics,
        "retrievedAt": utc_now_iso(),
    }


def _fetch_history_sync(symbol: str, period: str, interval: str) -> dict[str, Any]:
    ticker = yf.Ticker(symbol)
    df = ticker.history(period=period, interval=interval, auto_adjust=False, actions=False)
    currency = None
    try:
        fast = ticker.fast_info
        currency = clean_str(getattr(fast, "currency", None) or (fast.get("currency") if isinstance(fast, dict) else None))
    except Exception:
        currency = None

    points: list[dict[str, Any]] = []
    if df is not None and not df.empty:
        for ts, row in df.iterrows():
            close = clean_float(row.get("Close"))
            if close is None:
                continue
            dt = ts.strftime("%Y-%m-%d") if hasattr(ts, "strftime") else str(ts)[:10]
            points.append(
                {
                    "date": dt,
                    "open": clean_float(row.get("Open")),
                    "high": clean_float(row.get("High")),
                    "low": clean_float(row.get("Low")),
                    "close": close,
                    "adjClose": clean_float(row.get("Adj Close")),
                    "volume": clean_int(row.get("Volume")),
                    "currency": currency,
                }
            )

    points.sort(key=lambda p: p["date"])
    return {
        "symbol": symbol.upper(),
        "period": period,
        "interval": interval,
        "currency": currency,
        "points": points,
        "retrievedAt": utc_now_iso(),
    }


def _extract_income(df: pd.DataFrame | None, frequency: Literal["annual", "quarterly"], currency: str | None) -> list[dict[str, Any]]:
    if df is None or df.empty:
        return []
    rows: list[dict[str, Any]] = []
    for col in df.columns:
        dt = col.strftime("%Y-%m-%d") if hasattr(col, "strftime") else str(col)[:10]
        fy = dt[:4] if len(dt) >= 4 else None
        quarter = f"Q{((col.month - 1) // 3) + 1}" if (frequency == "quarterly" and hasattr(col, "month")) else "FY"
        rows.append(
            {
                "date": dt,
                "fiscalYear": fy,
                "period": quarter,
                "frequency": frequency,
                "currency": currency,
                "units": "absolute",
                "revenue": pick_row_value(df, col, ["Total Revenue", "Operating Revenue", "Revenue"]),
                "costOfRevenue": pick_row_value(df, col, ["Cost Of Revenue", "Reconciled Cost Of Revenue"]),
                "grossProfit": pick_row_value(df, col, ["Gross Profit"]),
                "researchAndDevelopment": pick_row_value(df, col, ["Research And Development"]),
                "operatingExpenses": pick_row_value(df, col, ["Operating Expense", "Total Expenses"]),
                "operatingIncome": pick_row_value(df, col, ["Operating Income", "EBIT", "Total Operating Income As Reported"]),
                "ebitda": pick_row_value(df, col, ["EBITDA", "Normalized EBITDA"]),
                "interestExpense": pick_row_value(df, col, ["Interest Expense", "Interest Expense Non Operating"]),
                "netIncome": pick_row_value(df, col, ["Net Income", "Net Income Common Stockholders", "Net Income Continuous Operations"]),
                "eps": pick_row_value(df, col, ["Basic EPS"]),
                "epsDiluted": pick_row_value(df, col, ["Diluted EPS"]),
            }
        )
    rows.sort(key=lambda r: r["date"] or "", reverse=True)
    return rows


def _extract_balance(df: pd.DataFrame | None, frequency: Literal["annual", "quarterly"], currency: str | None) -> list[dict[str, Any]]:
    if df is None or df.empty:
        return []
    rows: list[dict[str, Any]] = []
    for col in df.columns:
        dt = col.strftime("%Y-%m-%d") if hasattr(col, "strftime") else str(col)[:10]
        fy = dt[:4] if len(dt) >= 4 else None
        quarter = f"Q{((col.month - 1) // 3) + 1}" if (frequency == "quarterly" and hasattr(col, "month")) else "FY"
        rows.append(
            {
                "date": dt,
                "fiscalYear": fy,
                "period": quarter,
                "frequency": frequency,
                "currency": currency,
                "units": "absolute",
                "cashAndEquivalents": pick_row_value(df, col, ["Cash And Cash Equivalents", "Cash Financial", "Cash Equivalents"]),
                "cashAndShortTermInvestments": pick_row_value(df, col, ["Cash Cash Equivalents And Short Term Investments", "Cash And Cash Equivalents"]),
                "totalCurrentAssets": pick_row_value(df, col, ["Current Assets"]),
                "totalCurrentLiabilities": pick_row_value(df, col, ["Current Liabilities"]),
                "totalAssets": pick_row_value(df, col, ["Total Assets"]),
                "totalLiabilities": pick_row_value(df, col, ["Total Liabilities Net Minority Interest", "Total Liabilities"]),
                "totalEquity": pick_row_value(df, col, ["Stockholders Equity", "Total Equity Gross Minority Interest", "Common Stock Equity"]),
                "shortTermDebt": pick_row_value(df, col, ["Current Debt", "Current Debt And Capital Lease Obligation"]),
                "longTermDebt": pick_row_value(df, col, ["Long Term Debt", "Long Term Debt And Capital Lease Obligation"]),
                "totalDebt": pick_row_value(df, col, ["Total Debt"]),
                "netDebt": pick_row_value(df, col, ["Net Debt"]),
            }
        )
    rows.sort(key=lambda r: r["date"] or "", reverse=True)
    return rows


def _extract_cashflow(df: pd.DataFrame | None, frequency: Literal["annual", "quarterly"], currency: str | None) -> list[dict[str, Any]]:
    if df is None or df.empty:
        return []
    rows: list[dict[str, Any]] = []
    for col in df.columns:
        dt = col.strftime("%Y-%m-%d") if hasattr(col, "strftime") else str(col)[:10]
        fy = dt[:4] if len(dt) >= 4 else None
        quarter = f"Q{((col.month - 1) // 3) + 1}" if (frequency == "quarterly" and hasattr(col, "month")) else "FY"
        ocf = pick_row_value(df, col, ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"])
        capex = pick_row_value(df, col, ["Capital Expenditure", "Capital Expenditure Reported"])
        fcf = pick_row_value(df, col, ["Free Cash Flow"])
        if fcf is None and ocf is not None and capex is not None:
            fcf = ocf + capex
        rows.append(
            {
                "date": dt,
                "fiscalYear": fy,
                "period": quarter,
                "frequency": frequency,
                "currency": currency,
                "units": "absolute",
                "operatingCashFlow": ocf,
                "investingCashFlow": pick_row_value(df, col, ["Investing Cash Flow", "Cash Flow From Continuing Investing Activities"]),
                "financingCashFlow": pick_row_value(df, col, ["Financing Cash Flow", "Cash Flow From Continuing Financing Activities"]),
                "capitalExpenditure": capex,
                "freeCashFlow": fcf,
                "dividendsPaid": pick_row_value(df, col, ["Cash Dividends Paid", "Common Stock Dividend Paid"]),
                "stockRepurchased": pick_row_value(df, col, ["Repurchase Of Capital Stock", "Common Stock Payments"]),
                "stockBasedCompensation": pick_row_value(df, col, ["Stock Based Compensation"]),
            }
        )
    rows.sort(key=lambda r: r["date"] or "", reverse=True)
    return rows


def _fetch_statements_sync(symbol: str, frequency: Literal["annual", "quarterly"]) -> dict[str, Any]:
    ticker = yf.Ticker(symbol)
    currency = None
    try:
        info = ticker.info or {}
        currency = clean_str(info.get("financialCurrency") or info.get("currency"))
    except Exception:
        currency = None

    if frequency == "annual":
        inc_df = ticker.income_stmt
        bal_df = ticker.balance_sheet
        cf_df = ticker.cashflow
    else:
        inc_df = ticker.quarterly_income_stmt
        bal_df = ticker.quarterly_balance_sheet
        cf_df = ticker.quarterly_cashflow

    return {
        "symbol": symbol.upper(),
        "frequency": frequency,
        "currency": currency,
        "units": "absolute",
        "incomeStatements": _extract_income(inc_df, frequency, currency),
        "balanceSheets": _extract_balance(bal_df, frequency, currency),
        "cashFlowStatements": _extract_cashflow(cf_df, frequency, currency),
        "retrievedAt": utc_now_iso(),
    }


def _fetch_actions_sync(symbol: str) -> dict[str, Any]:
    ticker = yf.Ticker(symbol)
    currency = None
    try:
        fast = ticker.fast_info
        currency = clean_str(getattr(fast, "currency", None) or (fast.get("currency") if isinstance(fast, dict) else None))
    except Exception:
        currency = None

    dividends: list[dict[str, Any]] = []
    div_series = ticker.dividends
    if div_series is not None and not div_series.empty:
        for ts, val in div_series.items():
            amt = clean_float(val)
            if amt is None or amt == 0:
                continue
            dt = ts.strftime("%Y-%m-%d") if hasattr(ts, "strftime") else str(ts)[:10]
            dividends.append({"date": dt, "amount": amt, "currency": currency})
    dividends.sort(key=lambda d: d["date"], reverse=True)

    splits: list[dict[str, Any]] = []
    split_series = ticker.splits
    if split_series is not None and not split_series.empty:
        for ts, val in split_series.items():
            ratio = clean_float(val)
            if ratio is None or ratio == 0:
                continue
            dt = ts.strftime("%Y-%m-%d") if hasattr(ts, "strftime") else str(ts)[:10]
            label = f"{int(ratio)}:1" if ratio.is_integer() else f"{ratio}:1"
            splits.append({"date": dt, "ratio": ratio, "label": label})
    splits.sort(key=lambda s: s["date"], reverse=True)

    return {
        "symbol": symbol.upper(),
        "currency": currency,
        "dividends": dividends,
        "splits": splits,
        "retrievedAt": utc_now_iso(),
    }


async def run_cached(cache_key: str, fn, *args):
    cached = cache_get(cache_key)
    if cached is not None:
        return cached
    async with FETCH_SEMAPHORE:
        try:
            result = await asyncio.to_thread(fn, *args)
            cache_set(cache_key, result)
            return result
        except HTTPException:
            raise
        except Exception as err:
            logger.warning("Fetch failed for %s: %s", cache_key, err)
            raise classify_error(err)


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "service": "yfinance-service",
        "yfinanceVersion": getattr(yf, "__version__", "unknown"),
        "timestamp": utc_now_iso(),
    }


@app.get("/api/v1/profile/{symbol}")
async def get_profile(symbol: str):
    return await run_cached(f"profile:{symbol.upper()}", _fetch_profile_sync, symbol.upper())


@app.get("/api/v1/history/{symbol}")
async def get_history(
    symbol: str,
    period: str = Query(default="5y", pattern="^(1mo|3mo|6mo|1y|2y|5y|10y|max)$"),
    interval: str = Query(default="1d", pattern="^(1d|1wk|1mo)$"),
):
    return await run_cached(f"history:{symbol.upper()}:{period}:{interval}", _fetch_history_sync, symbol.upper(), period, interval)


@app.get("/api/v1/statements/{symbol}")
async def get_statements(
    symbol: str,
    frequency: Literal["annual", "quarterly"] = Query(default="annual"),
):
    return await run_cached(f"statements:{symbol.upper()}:{frequency}", _fetch_statements_sync, symbol.upper(), frequency)


@app.get("/api/v1/actions/{symbol}")
async def get_actions(symbol: str):
    return await run_cached(f"actions:{symbol.upper()}", _fetch_actions_sync, symbol.upper())

