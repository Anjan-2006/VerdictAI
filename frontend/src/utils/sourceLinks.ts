import type { SourceReference } from "../types/api";

function extractDisplayDomain(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, "");
  } catch {
    return null;
  }
}

/**
 * Resolves internal API URLs (e.g. http://127.0.0.1:8001/api/v1/... or key-gated FMP JSON endpoints)
 * into real, human-verifiable public financial pages so users can independently verify every figure.
 * Real external web/filing URLs (IR PDFs, NSE, WSJ, Reuters, etc.) are preserved untouched.
 */
export function resolveVerifiableSourceUrl(source: Pick<SourceReference, "url" | "title" | "provider" | "type">, symbol: string): {
  url: string;
  label: string;
  domain: string;
  isPublicVerificationLink: boolean;
} {
  const rawUrl = source.url || "";
  const isInternalApi =
    /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(rawUrl) ||
    /^https?:\/\/financialmodelingprep\.com\/stable\//i.test(rawUrl);

  if (!isInternalApi) {
    const domain = extractDisplayDomain(rawUrl) ?? source.provider;
    return { url: rawUrl, label: domain, domain, isPublicVerificationLink: true };
  }

  const sym = encodeURIComponent(symbol.toUpperCase());
  const lowerTitle = source.title.toLowerCase();

  if (lowerTitle.includes("balance sheet")) {
    return {
      url: `https://finance.yahoo.com/quote/${sym}/balance-sheet/`,
      label: "Verify on Yahoo Finance · Balance Sheet",
      domain: "finance.yahoo.com",
      isPublicVerificationLink: true,
    };
  }
  if (lowerTitle.includes("cash flow")) {
    return {
      url: `https://finance.yahoo.com/quote/${sym}/cash-flow/`,
      label: "Verify on Yahoo Finance · Cash Flow",
      domain: "finance.yahoo.com",
      isPublicVerificationLink: true,
    };
  }
  if (lowerTitle.includes("income statement")) {
    return {
      url: `https://finance.yahoo.com/quote/${sym}/financials/`,
      label: "Verify on Yahoo Finance · Financials",
      domain: "finance.yahoo.com",
      isPublicVerificationLink: true,
    };
  }
  if (lowerTitle.includes("historical") || lowerTitle.includes("dividend")) {
    return {
      url: `https://finance.yahoo.com/quote/${sym}/history/`,
      label: "Verify on Yahoo Finance · Historical Data",
      domain: "finance.yahoo.com",
      isPublicVerificationLink: true,
    };
  }
  if (lowerTitle.includes("metric") || lowerTitle.includes("ratio")) {
    return {
      url: `https://finance.yahoo.com/quote/${sym}/key-statistics/`,
      label: "Verify on Yahoo Finance · Key Statistics",
      domain: "finance.yahoo.com",
      isPublicVerificationLink: true,
    };
  }
  if (lowerTitle.includes("profile")) {
    return {
      url: `https://finance.yahoo.com/quote/${sym}/profile/`,
      label: "Verify on Yahoo Finance · Profile",
      domain: "finance.yahoo.com",
      isPublicVerificationLink: true,
    };
  }

  return {
    url: `https://finance.yahoo.com/quote/${sym}/`,
    label: "Verify on Yahoo Finance · Quote",
    domain: "finance.yahoo.com",
    isPublicVerificationLink: true,
  };
}
