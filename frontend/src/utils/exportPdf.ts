import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { FinalReport, ResearchDocument } from "../types/api";
import {
  formatCurrencyCompact,
  formatDate,
  formatPercent,
  formatPrice,
  formatRatio,
  stanceLabel,
} from "./format";
import { resolveVerifiableSourceUrl } from "./sourceLinks";

/**
 * Generates an institutional VerdictAI Equity Research Report PDF from actual
 * persisted report data.
 *
 * IMPORTANT: jsPDF built-in Helvetica uses WinAnsi (Latin-1) encoding.
 * Any non-Latin-1 Unicode character (such as ₹ U+20B9, non-breaking hyphen ‑ U+2011,
 * curly quotes, or em-dashes) causes jsPDF to fall back to broken UTF-16 character
 * spacing and clip lines off the right margin. `pdfSafe()` normalizes ALL text cleanly
 * to crisp WinAnsi ASCII before rendering.
 */

const NAVY: [number, number, number] = [24, 54, 84];
const SLATE: [number, number, number] = [74, 91, 110];
const INK: [number, number, number] = [20, 34, 51];
const SUBTLE_BG: [number, number, number] = [239, 243, 248];
const RULE: [number, number, number] = [210, 220, 232];
const LINK_BLUE: [number, number, number] = [29, 78, 128];

/** Converts Unicode symbols/punctuation to clean WinAnsi-safe ASCII for jsPDF Helvetica. */
export function pdfSafe(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/₹\s*/g, "INR ")
    .replace(/€\s*/g, "EUR ")
    .replace(/£\s*/g, "GBP ")
    .replace(/¥\s*/g, "JPY ")
    .replace(/[\u2010\u2011\u2012\u2013\u2212]/g, "-")
    .replace(/[\u2014\u2015]/g, " - ")
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/\u2022/g, "-")
    .replace(/[^\x20-\x7E\n]/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export function exportReportToPdf(docData: ResearchDocument): void {
  const report: FinalReport | null = docData.finalReport;
  if (!report) throw new Error("Cannot export PDF: final report is unavailable.");

  const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const marginX = 44;
  const contentW = pageW - marginX * 2;
  let y = 48;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 52) {
      pdf.addPage();
      y = 48;
    }
  };

  const sectionHeading = (title: string, minContentAfter = 70) => {
    ensureSpace(34 + minContentAfter);
    y += 8;
    pdf.setDrawColor(...RULE);
    pdf.setLineWidth(0.75);
    pdf.line(marginX, y, pageW - marginX, y);
    y += 18;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12.5);
    pdf.setTextColor(...NAVY);
    pdf.text(pdfSafe(title), marginX, y);
    y += 14;
  };

  const subHeading = (title: string, minContentAfter = 55) => {
    ensureSpace(22 + minContentAfter);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9.5);
    pdf.setTextColor(...INK);
    pdf.text(pdfSafe(title), marginX, y);
    y += 12;
  };

  const paragraph = (text: string | null | undefined, opts?: { bold?: boolean; muted?: boolean; size?: number }) => {
    const clean = pdfSafe(text);
    if (!clean) return;
    const size = opts?.size ?? 9.5;
    pdf.setFont("helvetica", opts?.bold ? "bold" : "normal");
    pdf.setFontSize(size);
    pdf.setTextColor(...(opts?.muted ? SLATE : INK));
    const lines = pdf.splitTextToSize(clean, contentW) as string[];
    const lineH = size * 1.44;
    for (const line of lines) {
      ensureSpace(lineH + 4);
      pdf.text(line, marginX, y);
      y += lineH;
    }
    y += 5;
  };

  const bulletList = (items: string[]) => {
    if (!items.length) return;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.2);
    pdf.setTextColor(...INK);
    const lineH = 13.5;
    for (const rawItem of items) {
      const clean = pdfSafe(rawItem);
      if (!clean) continue;
      const lines = pdf.splitTextToSize(`-  ${clean}`, contentW - 8) as string[];
      ensureSpace(lines.length * lineH + 4);
      for (let i = 0; i < lines.length; i++) {
        pdf.text(lines[i], marginX + (i === 0 ? 4 : 13), y);
        y += lineH;
      }
      y += 2.5;
    }
    y += 4;
  };

  const runTable = (head: string[], body: string[][]) => {
    if (!body.length) return;
    ensureSpace(64);
    autoTable(pdf, {
      startY: y,
      margin: { left: marginX, right: marginX },
      head: [head.map(pdfSafe)],
      body: body.map((row) => row.map(pdfSafe)),
      styles: {
        font: "helvetica",
        fontSize: 8.5,
        textColor: INK,
        cellPadding: 5.5,
        overflow: "linebreak",
        lineColor: RULE,
        lineWidth: 0.35,
      },
      headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [247, 249, 252] },
    });
    const lastY = (pdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
    y = (lastY ?? y + 40) + 14;
  };

  const profile = report.companyOverview.facts;
  const quote = report.stockAnalysis.facts.quote;
  const perf = report.stockAnalysis.facts.performance;
  const facts = report.financialAnalysis.facts;
  const stmtCurr =
    facts.incomeStatements?.[0]?.currency ??
    facts.balanceSheets?.[0]?.currency ??
    facts.cashFlowStatements?.[0]?.currency ??
    profile?.currency ??
    null;

  // ---- Header Banner ----
  pdf.setFillColor(...NAVY);
  pdf.rect(0, 0, pageW, 70, "F");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(16);
  pdf.setTextColor(255, 255, 255);
  pdf.text("VerdictAI", marginX, 30);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(210, 224, 240);
  pdf.text("Multi-Agent Equity Research Report", marginX, 46);
  pdf.text(pdfSafe(`Generated ${formatDate(report.createdAt)}`), pageW - marginX, 30, { align: "right" });
  pdf.text(pdfSafe(`Status: ${report.status}`), pageW - marginX, 46, { align: "right" });

  y = 94;
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(18);
  pdf.setTextColor(...INK);
  const titleLines = pdf.splitTextToSize(pdfSafe(`${report.companyName ?? report.symbol} (${report.symbol})`), contentW) as string[];
  for (const line of titleLines) {
    pdf.text(line, marginX, y);
    y += 22;
  }
  paragraph(`Research question: ${report.question}`, { muted: true, size: 9.8 });

  // ---- 1. Company Overview ----
  sectionHeading("1. Company Overview", 90);
  runTable(
    ["Exchange", "Sector", "Industry", "Share Price", "Market Cap", "1Y Return"],
    [
      [
        profile?.exchange ?? "Unavailable",
        profile?.sector ?? "Unavailable",
        profile?.industry ?? "Unavailable",
        formatPrice(quote?.price, profile?.currency),
        formatCurrencyCompact(quote?.marketCap ?? profile?.marketCap, profile?.currency),
        formatPercent(perf?.return1Y),
      ],
    ],
  );
  if (report.companyOverview.interpretation) {
    paragraph(report.companyOverview.interpretation.overview);
    paragraph(report.companyOverview.interpretation.businessModel, { muted: true });
  }

  // ---- 2. Arbiter's Final Verdict & Confidence ----
  sectionHeading("2. Arbiter's Final Verdict & Confidence", 110);
  const arbiter = report.arbiterAnalysis.data;
  if (!arbiter) {
    paragraph(`Arbiter verdict unavailable (${report.arbiterAnalysis.error ?? report.arbiterAnalysis.status}).`, { muted: true });
  } else {
    ensureSpace(50);
    pdf.setFillColor(...SUBTLE_BG);
    pdf.roundedRect(marginX, y - 6, contentW, 38, 4, 4, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10.5);
    pdf.setTextColor(...NAVY);
    pdf.text(pdfSafe(`Overall Stance: ${stanceLabel(arbiter.overallStance)}`), marginX + 10, y + 11);
    pdf.text(
      pdfSafe(`Confidence: ${arbiter.confidence.score}/100 (${arbiter.confidence.level})`),
      pageW - marginX - 10,
      y + 11,
      { align: "right" },
    );
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.2);
    pdf.setTextColor(...SLATE);
    pdf.text("Independent multi-agent synthesis - informational research only, not financial advice.", marginX + 10, y + 24);
    y += 44;

    subHeading("Direct Answer", 30);
    paragraph(arbiter.answerToResearchQuestion);
    subHeading("Overall Assessment", 30);
    paragraph(arbiter.overallAssessment);
    paragraph(`Confidence Rationale: ${arbiter.confidence.explanation}`, { muted: true });
  }

  // ---- 3. Financial Analysis ----
  sectionHeading("3. Financial Analysis", 110);
  const d = facts.computedMetrics;
  runTable(
    ["Rev Growth (YoY)", "Gross Margin", "Op. Margin", "Net Margin", "FCF Margin", "Debt / Equity", "P/E", "EV / EBITDA"],
    [
      [
        formatPercent(d.revenueGrowthYoY),
        formatPercent(d.grossMargin),
        formatPercent(d.operatingMargin),
        formatPercent(d.netMargin),
        formatPercent(d.freeCashFlowMargin),
        formatRatio(d.debtToEquity),
        formatRatio(facts.latestRatios?.priceToEarnings),
        formatRatio(facts.latestKeyMetrics?.evToEbitda),
      ],
    ],
  );

  if (facts.incomeStatements?.length) {
    subHeading(`Annual Income Statements (${stmtCurr ?? "currency n/a"})`, 95);
    runTable(
      ["Fiscal Year", "Revenue", "Gross Profit", "Operating Income", "Net Income", "Diluted EPS"],
      facts.incomeStatements.slice(0, 5).map((r) => [
        r.fiscalYear ?? r.date ?? "-",
        formatCurrencyCompact(r.revenue, r.currency ?? stmtCurr),
        formatCurrencyCompact(r.grossProfit, r.currency ?? stmtCurr),
        formatCurrencyCompact(r.operatingIncome, r.currency ?? stmtCurr),
        formatCurrencyCompact(r.netIncome, r.currency ?? stmtCurr),
        r.epsDiluted != null ? r.epsDiluted.toFixed(2) : "Unavailable",
      ]),
    );
  }

  if (facts.cashFlowStatements?.length) {
    subHeading(`Annual Cash Flow Statements (${stmtCurr ?? "currency n/a"})`, 95);
    runTable(
      ["Fiscal Year", "Operating CF", "Capital Expenditure", "Free Cash Flow"],
      facts.cashFlowStatements.slice(0, 5).map((r) => [
        r.fiscalYear ?? r.date ?? "-",
        formatCurrencyCompact(r.operatingCashFlow, r.currency ?? stmtCurr),
        formatCurrencyCompact(r.capitalExpenditure, r.currency ?? stmtCurr),
        formatCurrencyCompact(r.freeCashFlow, r.currency ?? stmtCurr),
      ]),
    );
  }

  if (report.financialAnalysis.interpretation) {
    paragraph(report.financialAnalysis.interpretation.summary);
  }

  // ---- 4. Research Agent Findings ----
  sectionHeading("4. Research Agent Findings", 80);
  const research = report.researchFindings.data;
  if (research) {
    bulletList(
      research.keyFindings.map(
        (f) => `[${f.category}] ${f.finding}${f.sourceIds.length ? ` [${f.sourceIds.join(", ")}]` : ""}`,
      ),
    );
    if (report.recentDevelopments.length) {
      subHeading("Recent Developments", 50);
      bulletList(
        report.recentDevelopments.slice(0, 6).map((dev) => `${dev.title} (${dev.date}): ${dev.summary}`),
      );
    }
  } else {
    paragraph("Research Agent findings unavailable.", { muted: true });
  }

  // ---- 5. Bull Case ----
  sectionHeading("5. Bull Case", 80);
  const bull = report.bullAnalysis.data;
  if (bull) {
    paragraph(bull.thesis, { bold: true });
    bulletList(
      bull.bullishArguments.map(
        (a) => `${a.argument} (${a.strength}): ${a.reasoning}${a.sourceIds.length ? ` [${a.sourceIds.join(", ")}]` : ""}`,
      ),
    );
    if (bull.keyAssumptions.length) {
      subHeading("Key Assumptions", 40);
      bulletList(bull.keyAssumptions);
    }
  } else {
    paragraph("Bull Agent analysis unavailable.", { muted: true });
  }

  // ---- 6. Bear Case ----
  sectionHeading("6. Bear Case", 80);
  const bear = report.bearAnalysis.data;
  if (bear) {
    paragraph(bear.thesis, { bold: true });
    bulletList(
      bear.bearishArguments.map(
        (a) => `${a.argument} (${a.severity}): ${a.reasoning}${a.sourceIds.length ? ` [${a.sourceIds.join(", ")}]` : ""}`,
      ),
    );
  } else {
    paragraph("Bear Agent analysis unavailable.", { muted: true });
  }

  // ---- 7. Arbiter Analysis ----
  sectionHeading("7. Arbiter Analysis", 90);
  if (arbiter) {
    if (arbiter.conflictingClaims.length) {
      runTable(
        ["Topic", "Bull View", "Bear View", "Arbiter Evaluation"],
        arbiter.conflictingClaims.map((c) => [c.topic, c.bullView, c.bearView, c.evaluation]),
      );
    }
    if (arbiter.keyFactorsToMonitor.length) {
      subHeading("Key Factors to Monitor", 45);
      bulletList(arbiter.keyFactorsToMonitor.map((f) => `${f.factor}: ${f.why}`));
    }
    subHeading("Balanced Conclusion", 35);
    paragraph(arbiter.balancedConclusion);
  } else {
    paragraph("Arbiter analysis unavailable.", { muted: true });
  }

  // ---- 8. Citations & Verifiable Sources ----
  sectionHeading("8. Citations & Verifiable Sources", 80);
  if (report.sources.length) {
    // Deduplicate identical public verification links so the list is crisp and useful
    const seenUrls = new Set<string>();
    const verifiable = report.sources
      .map((s) => {
        const resolved = resolveVerifiableSourceUrl(s, report.symbol);
        return { ...s, publicUrl: resolved.url, publicProvider: resolved.label };
      })
      .filter((s) => {
        if (s.type === "web") return true;
        if (seenUrls.has(s.publicUrl)) return false;
        seenUrls.add(s.publicUrl);
        return true;
      });

    for (const s of verifiable.slice(0, 28)) {
      const headingText = pdfSafe(`[${s.id}] ${s.title} (${s.publicProvider})`);
      const headingLines = pdf.splitTextToSize(headingText, contentW) as string[];
      ensureSpace(headingLines.length * 11.5 + 16);

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8.5);
      pdf.setTextColor(...NAVY);
      for (const line of headingLines) {
        pdf.text(line, marginX, y);
        y += 11;
      }

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7.8);
      pdf.setTextColor(...LINK_BLUE);
      const displayUrl = pdfSafe(s.publicUrl.length > 92 ? `${s.publicUrl.slice(0, 89)}...` : s.publicUrl);
      pdf.textWithLink(displayUrl, marginX + 10, y, { url: s.publicUrl });
      y += 13;
    }
  }

  // ---- 9. Data Completeness, Recovered Metrics & Disclaimer ----
  sectionHeading("9. Financial Data Completeness & Disclosures", 70);
  const comp = report.workflowSummary?.financialDataCompleteness;
  if (comp) {
    paragraph(
      `Primary API datasets: ${comp.primaryApi ?? comp.availableDatasets} | Verified fallback metrics: ${comp.verifiedFallback ?? 0} | Estimated metrics: ${comp.estimated ?? 0} | Unavailable datasets: ${comp.unavailable ?? 0}`,
      { muted: true },
    );
  }
  const recovered = facts.recoveredMetrics ?? docData.financialData?.recoveredData?.recoveredMetrics ?? [];
  if (recovered.length) {
    subHeading("Recovered Financial Metrics (Official Filings / Verified Fallback)", 75);
    runTable(
      ["Metric", "Reported Value", "Period & Frequency", "Basis", "Provenance"],
      recovered.map((m) => [
        m.metric,
        `${m.originalValue.toLocaleString()} ${m.currency} ${m.originalUnit}`,
        `${m.reportingPeriod} (${m.frequency}${m.isCumulative ? ", cumulative" : ""})`,
        m.consolidationBasis,
        m.provenance,
      ]),
    );
  }
  paragraph(`Disclaimer: ${report.disclaimer}`, { muted: true, size: 8 });

  // ---- Page Numbers ----
  const pageCount = pdf.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    pdf.setPage(p);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(...SLATE);
    pdf.text(pdfSafe(`VerdictAI Research Memo - ${report.symbol}`), marginX, pageH - 22);
    pdf.text(`Page ${p} of ${pageCount}`, pageW - marginX, pageH - 22, { align: "right" });
  }

  const safeSym = report.symbol.replace(/[^A-Z0-9._-]/gi, "_");
  const datePart = (report.createdAt || new Date().toISOString()).slice(0, 10);
  pdf.save(`VerdictAI_${safeSym}_${datePart}.pdf`);
}
