import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle } from "lucide-react";
import { findCuratedCompany, type CuratedCompany } from "../data/companies";
import { api, ApiClientError } from "../services/api";
import { validateQuestionForCompany } from "../utils/questionValidation";
import { CompanyAutocomplete } from "../components/ui/CompanyAutocomplete";
import { Button } from "../components/ui/Primitives";
import { useToast } from "../components/ui/Toast";

const EXAMPLES = [
  { symbol: "NVDA", question: "Is NVIDIA's growth sustainable over the next five years?" },
  { symbol: "AAPL", question: "Is Apple a good long-term investment given current valuation?" },
  { symbol: "RELIANCE.NS", question: "What are Reliance Industries' growth prospects and cash flow trends?" },
  { symbol: "TCS.NS", question: "Is TCS financially strong enough to weather IT spending cycles?" },
];

export function NewResearchPage() {
  const navigate = useNavigate();
  const { notify } = useToast();

  const [selectedCompany, setSelectedCompany] = useState<CuratedCompany | null>(null);
  const [question, setQuestion] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ company?: string; question?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const relevanceCheck = useMemo(
    () => validateQuestionForCompany(selectedCompany, question),
    [selectedCompany, question],
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const cleanedQuestion = question.trim();
    const nextErrors: { company?: string; question?: string } = {};

    if (!selectedCompany) {
      nextErrors.company = "Select a company from the dropdown list.";
    }
    if (cleanedQuestion.length > 0 && cleanedQuestion.length < 5) {
      nextErrors.question = "Question must be at least 5 characters, or leave blank for a general profile.";
    } else if (cleanedQuestion.length > 500) {
      nextErrors.question = "Question must be 500 characters or fewer.";
    } else if (relevanceCheck.status !== "valid") {
      nextErrors.question = relevanceCheck.message ?? "Your investment question must match the selected company.";
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !selectedCompany) return;

    setSubmitting(true);
    try {
      const started = await api.startResearch({
        symbol: selectedCompany.symbol,
        question:
          cleanedQuestion ||
          "What is the overall investment profile of this company, including its growth prospects, financial health and major risks?",
      });
      notify(`Analysis started for ${selectedCompany.name} (${started.symbol}).`, "success");
      navigate(`/research/${started.id}/progress`);
    } catch (err) {
      if (err instanceof ApiClientError && err.details?.length) {
        setSubmitError(err.details.map((d) => d.message).join(" "));
      } else {
        setSubmitError(err instanceof Error ? err.message : "Could not start analysis.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div className="border-b pb-5" style={{ borderColor: "var(--border-subtle)" }}>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]" style={{ color: "var(--text-primary)" }}>
          New analysis
        </h1>
        <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          Choose a company and enter your investment question. VerdictAI retrieves financial statements, filings, and
          recent news, then runs Research, Bull, Bear, and Arbiter agents.
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[var(--radius-md)] border p-3.5 text-sm"
            style={{ backgroundColor: "var(--bear-bg)", borderColor: "var(--bear-border)", color: "var(--bear)" }}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        <CompanyAutocomplete
          selected={selectedCompany}
          onSelect={(company) => {
            setSelectedCompany(company);
            if (fieldErrors.company) setFieldErrors((p) => ({ ...p, company: undefined }));
          }}
          error={fieldErrors.company}
        />

        {/* Investment question */}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <label htmlFor="question-input" className="block text-sm font-medium" style={{ color: "var(--text-primary)" }}>
              Investment question
            </label>
            <span className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
              {question.length}/500
            </span>
          </div>
          <textarea
            id="question-input"
            rows={4}
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value);
              if (fieldErrors.question) setFieldErrors((p) => ({ ...p, question: undefined }));
            }}
            placeholder={
              selectedCompany
                ? `Ask an investment question about ${selectedCompany.name} (${selectedCompany.symbol})…`
                : "Is NVIDIA's growth sustainable over the next five years?"
            }
            aria-invalid={Boolean(fieldErrors.question || relevanceCheck.status !== "valid")}
            className="w-full resize-y rounded-[var(--radius-md)] border px-3.5 py-2.5 text-sm leading-relaxed"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor:
                fieldErrors.question || relevanceCheck.status === "mismatch"
                  ? "var(--bear)"
                  : relevanceCheck.status === "ambiguous"
                    ? "var(--warn)"
                    : "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          />
          {relevanceCheck.status !== "valid" && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[var(--radius-md)] border px-3.5 py-2.5 text-xs leading-relaxed"
              style={
                relevanceCheck.status === "mismatch"
                  ? { backgroundColor: "var(--bear-bg)", borderColor: "var(--bear-border)", color: "var(--bear)" }
                  : { backgroundColor: "var(--warn-bg)", borderColor: "var(--warn-border)", color: "var(--warn)" }
              }
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{relevanceCheck.message}</span>
            </div>
          )}
          {fieldErrors.question && relevanceCheck.status === "valid" && (
            <p className="text-xs" style={{ color: "var(--bear)" }}>
              {fieldErrors.question}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Full multi-agent analysis typically completes in 1–3 minutes.
          </p>
          <Button type="submit" variant="primary" size="lg" loading={submitting} disabled={relevanceCheck.status !== "valid"}>
            Analyze company
          </Button>
        </div>
      </form>

      {/* Example research briefs */}
      <section aria-labelledby="examples-heading" className="border-t pt-6" style={{ borderColor: "var(--border-subtle)" }}>
        <h2 id="examples-heading" className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
          Example research briefs
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {EXAMPLES.map((ex) => {
            const curated = findCuratedCompany(ex.symbol);
            return (
              <button
                key={ex.symbol}
                type="button"
                onClick={() => {
                  if (curated) setSelectedCompany(curated);
                  setQuestion(ex.question);
                  setFieldErrors({});
                  setSubmitError(null);
                }}
                className="rounded-[var(--radius-md)] border p-3.5 text-left transition-colors hover:bg-[var(--bg-subtle)]"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                <div className="text-xs font-semibold tabular-nums" style={{ color: "var(--accent-primary)" }}>
                  {curated?.name ?? ex.symbol} · {ex.symbol}
                </div>
                <div className="mt-1 text-sm leading-snug" style={{ color: "var(--text-primary)" }}>
                  {ex.question}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
