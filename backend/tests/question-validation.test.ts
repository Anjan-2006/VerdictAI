import { describe, expect, it } from "vitest";
import { validateQuestionAgainstCompany } from "../src/utils/questionValidation";

describe("Investment question & selected company relevance validation", () => {
  it("rejects explicit company mismatch (NVDA selected, question about TCS)", () => {
    const res = validateQuestionAgainstCompany("NVDA", "Is TCS a good long-term investment?");
    expect(res.status).toBe("mismatch");
    expect(res.suggestedSymbol).toBe("TCS.NS");
    expect(res.message).toMatch(/Tata Consultancy Services/i);
    expect(res.message).toMatch(/NVIDIA/i);
  });

  it("rejects explicit company mismatch (AAPL selected, question about Tata Motors)", () => {
    const res = validateQuestionAgainstCompany("AAPL", "is Tata motors good to invest right now???");
    expect(res.status).toBe("mismatch");
    expect(res.message).toMatch(/Tata Motors/i);
    expect(res.message).toMatch(/Apple/i);
  });

  it("rejects explicit dollar-prefixed and exchange-suffixed mismatched tickers", () => {
    const r1 = validateQuestionAgainstCompany("AAPL", "What are the risks of investing in $TSLA?");
    expect(r1.status).toBe("mismatch");
    expect(r1.suggestedSymbol).toBe("TSLA");

    const r2 = validateQuestionAgainstCompany("NVDA", "Is INFY.NS undervalued right now?");
    expect(r2.status).toBe("mismatch");
    expect(r2.suggestedSymbol).toBe("INFY.NS");
  });

  it("accepts valid questions referencing the selected company or its demerged brand", () => {
    expect(validateQuestionAgainstCompany("TCS.NS", "Is TCS financially strong over the next 5 years?").status).toBe("valid");
    expect(validateQuestionAgainstCompany("TMPV.NS", "Is Tata Motors a good long-term investment?").status).toBe("valid");
    expect(validateQuestionAgainstCompany("TMCV.NS", "Can I invest in Tata Motors safely?").status).toBe("valid");
    expect(validateQuestionAgainstCompany("NVDA", "Is NVIDIA's AI data-center growth sustainable?").status).toBe("valid");
  });

  it("accepts general investment terminology without false positives on financial acronyms", () => {
    const res = validateQuestionAgainstCompany(
      "NVDA",
      "How strong are the company's PE ratio, EV/EBITDA, FCF, ROE, AI demand, IT spending, and long-term debt?",
    );
    expect(res.status).toBe("valid");
  });

  it("accepts peer comparisons when the selected company is explicitly mentioned", () => {
    const res = validateQuestionAgainstCompany("NVDA", "How does NVIDIA's GPU moat compare against AMD and Intel?");
    expect(res.status).toBe("valid");
  });

  it("flags ambiguous conglomerate references and asks the user to clarify", () => {
    const r1 = validateQuestionAgainstCompany("TCS.NS", "Is Tata a good long-term investment?");
    expect(r1.status).toBe("ambiguous");
    expect(r1.message).toMatch(/clarify/i);
    expect(r1.message).toMatch(/Tata Consultancy Services/i);

    const r2 = validateQuestionAgainstCompany("NVDA", "Is Adani financially safe right now?");
    expect(r2.status).toBe("ambiguous");
    expect(r2.message).toMatch(/Adani/i);
  });
});

