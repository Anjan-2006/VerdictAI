import axios from "axios";
import { PDFParse } from "pdf-parse";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";

/**
 * Downloads a remote financial filing PDF (e.g. official IR quarterly/half-year
 * results or NSE/BSE filing) and extracts text focused around Cash Flow Statements.
 * Bounded by size (12 MB) and timeout so large annual reports never stall the server.
 */

const MAX_PDF_BYTES = 12 * 1024 * 1024;

export interface PdfExtractionResult {
  url: string;
  text: string;
  cashFlowSection: string | null;
  pageCount: number | null;
}

/** Isolates the consolidated cash flow statement section from full PDF text. */
export function extractCashFlowSection(fullText: string): string | null {
  const patterns = [
    /consolidated\s+statement\s+of\s+cash\s+flows?/i,
    /statement\s+of\s+consolidated\s+cash\s+flows?/i,
    /consolidated\s+cash\s+flow\s+statement/i,
    /statement\s+of\s+cash\s+flows?/i,
    /cash\s+flow\s+from\s+operating\s+activities/i,
  ];

  for (const re of patterns) {
    const match = re.exec(fullText);
    if (match && match.index >= 0) {
      const start = Math.max(0, match.index - 400);
      const end = Math.min(fullText.length, match.index + 5500);
      return fullText.slice(start, end);
    }
  }
  return null;
}

export async function fetchAndExtractPdf(url: string): Promise<PdfExtractionResult | null> {
  try {
    const res = await axios.get<ArrayBuffer>(url, {
      responseType: "arraybuffer",
      timeout: Math.max(env.HTTP_TIMEOUT_MS, 20_000),
      maxContentLength: MAX_PDF_BYTES,
      maxBodyLength: MAX_PDF_BYTES,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; VerdictAIResearch/1.0)",
        Accept: "application/pdf,*/*",
      },
    });

    const contentType = String(res.headers["content-type"] ?? "").toLowerCase();
    const buffer = Buffer.from(res.data);
    // Verify PDF magic header (%PDF)
    if (!contentType.includes("pdf") && !buffer.subarray(0, 5).toString("ascii").startsWith("%PDF")) {
      return null;
    }

    const parser = new PDFParse({ data: buffer });
    try {
      const parsed = await parser.getText();
      const text = parsed.text ?? "";
      if (!text.trim()) return null;
      return {
        url,
        text,
        cashFlowSection: extractCashFlowSection(text),
        pageCount: typeof parsed.total === "number" ? parsed.total : null,
      };
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  } catch (err) {
    logger.warn({ url, err: err instanceof Error ? err.message : String(err) }, "PDF extraction skipped");
    return null;
  }
}

