import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { AlertCircle, ExternalLink, Loader2, Maximize2, MessageSquareText, Minimize2, Send, Trash2, X } from "lucide-react";
import { api, ApiClientError } from "../../services/api";
import type { FinalReport, ResearchDocument, SourceReference } from "../../types/api";
import { resolveVerifiableSourceUrl } from "../../utils/sourceLinks";
import {
  clearReportChatHistory,
  getReportChatHistory,
  saveReportChatHistory,
  type ChatMessage,
} from "../../utils/workspaceStore";

const SUGGESTED_QUESTIONS = [
  "Why did the Arbiter give this verdict?",
  "Why do the Bull and Bear Agents disagree?",
  "Explain the company's cash flow and balance sheet.",
  "What are the biggest risks identified in this report?",
  "Explain the financial ratios in simple terms.",
];

interface ReportChatPanelProps {
  doc: ResearchDocument;
  report: FinalReport;
  onClose: () => void;
  isWide?: boolean;
  onToggleWide?: () => void;
}

function normalizeCitationLinks(content: string): string {
  // Convert any [F4](http://...#source-F4) markdown links into clean [F4] tags
  return content.replace(/\[([FS]\d+)\]\([^)]+\)/gi, "[$1]");
}

function extractInlineCitationIds(content: string, sourceMap: Map<string, SourceReference>): string[] {
  const normalized = normalizeCitationLinks(content);
  const found = new Set<string>();
  const blocks = normalized.matchAll(/\[([^\]]+)\]/g);
  for (const block of blocks) {
    const ids = block[1].matchAll(/\b([FS]\d+)\b/gi);
    for (const m of ids) {
      const cid = m[1].toUpperCase();
      if (sourceMap.has(cid)) found.add(cid);
    }
  }
  return [...found];
}

function renderInlineFormatting(text: string, sourceMap: Map<string, SourceReference>, keyPrefix: string): ReactNode[] {
  // Tokenize **bold** and [F4] / [F4, S6] citations cleanly
  const normalized = normalizeCitationLinks(text);
  const tokens = normalized.split(/(\*\*[^*]+\*\*|\[[FS]\d+(?:\s*,\s*[FS]\d+)*\])/gi);

  return tokens.map((tok, i) => {
    const key = `${keyPrefix}-${i}`;
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return (
        <strong key={key} className="font-semibold" style={{ color: "var(--text-primary)" }}>
          {renderInlineFormatting(tok.slice(2, -2), sourceMap, `${key}-b`)}
        </strong>
      );
    }

    const bracketMatch = tok.match(/^\[([FS]\d+(?:\s*,\s*[FS]\d+)*)\]$/i);
    if (bracketMatch) {
      const ids = bracketMatch[1]
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter((id) => sourceMap.has(id));

      if (ids.length > 0) {
        return (
          <span key={key} className="mx-0.5 inline-flex flex-wrap items-center gap-1 align-baseline">
            {ids.map((id) => {
              const isFinancial = id.startsWith("F");
              const src = sourceMap.get(id);
              return (
                <a
                  key={`${key}-${id}`}
                  href={`#source-${id}`}
                  title={src ? `${id}: ${src.title}` : `Jump to source ${id}`}
                  className="inline-flex items-center rounded-[var(--radius-sm)] border px-1 py-0.5 text-[10px] font-semibold tabular-nums leading-none transition-opacity hover:opacity-80"
                  style={{
                    backgroundColor: isFinancial ? "var(--accent-primary-soft)" : "var(--bg-subtle)",
                    borderColor: isFinancial ? "var(--accent-primary-border)" : "var(--border-subtle)",
                    color: isFinancial ? "var(--accent-primary)" : "var(--text-secondary)",
                  }}
                >
                  {id}
                </a>
              );
            })}
          </span>
        );
      }
    }

    return <span key={key}>{tok}</span>;
  });
}

function isPipeRow(line: string): boolean {
  const t = line.trim();
  return t.startsWith("|") && t.endsWith("|") && t.split("|").length >= 3;
}

function isPipeSeparator(line: string): boolean {
  const t = line.trim();
  return /^\|[\s:|-]+\|$/.test(t);
}

/**
 * Renders assistant replies cleanly as formatted paragraphs, bullet lists, headings,
 * bold highlights, inline citation pills, and converts any stray Markdown pipe tables
 * into clean readable cards so raw pipes or asterisks are never shown to the user.
 */
function renderFormattedAssistantReply(content: string, sourceMap: Map<string, SourceReference>): ReactNode {
  const lines = normalizeCitationLinks(content).split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const raw = lines[idx];
    const trimmed = raw.trim();

    if (!trimmed) {
      idx++;
      continue;
    }

    // Markdown pipe table -> render as clean stacked rows (no raw | characters)
    if (isPipeRow(trimmed)) {
      const tableLines: string[] = [];
      while (idx < lines.length && isPipeRow(lines[idx].trim())) {
        tableLines.push(lines[idx].trim());
        idx++;
      }
      const parsedRows = tableLines
        .filter((l) => !isPipeSeparator(l))
        .map((l) =>
          l
            .slice(1, -1)
            .split("|")
            .map((cell) => cell.trim()),
        );
      const [headerRow, ...dataRows] = parsedRows;
      const bodyRows = dataRows.length > 0 ? dataRows : parsedRows;
      blocks.push(
        <div
          key={`tbl-${idx}`}
          className="space-y-1.5 rounded-[var(--radius-sm)] border p-2.5"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          {bodyRows.map((cells, rIdx) => {
            const title = cells[0] || "";
            const rest = cells.slice(1).filter(Boolean);
            return (
              <div
                key={`row-${rIdx}`}
                className={rIdx > 0 ? "border-t pt-1.5" : ""}
                style={rIdx > 0 ? { borderColor: "var(--border-subtle)" } : undefined}
              >
                <div className="text-[12.5px] leading-snug">
                  {title && (
                    <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                      {renderInlineFormatting(title, sourceMap, `tc-${idx}-${rIdx}-0`)}
                      {rest.length > 0 ? ": " : ""}
                    </span>
                  )}
                  {rest.map((cell, cIdx) => (
                    <span key={cIdx} style={{ color: "var(--text-secondary)" }}>
                      {cIdx > 0 ? " " : ""}
                      {renderInlineFormatting(cell, sourceMap, `tc-${idx}-${rIdx}-${cIdx + 1}`)}
                    </span>
                  ))}
                </div>
                {headerRow && dataRows.length === 0 && null}
              </div>
            );
          })}
        </div>,
      );
      continue;
    }

    // Headings (# / ## / ###)
    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <div key={`h-${idx}`} className="pt-1 text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
          {renderInlineFormatting(headingMatch[1], sourceMap, `ht-${idx}`)}
        </div>,
      );
      idx++;
      continue;
    }

    // Unordered bullet list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (idx < lines.length && /^[-*•]\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^[-*•]\s+/, ""));
        idx++;
      }
      blocks.push(
        <ul key={`ul-${idx}`} className="list-disc space-y-1 pl-4">
          {items.map((item, li) => (
            <li key={li} className="leading-relaxed">
              {renderInlineFormatting(item, sourceMap, `uli-${idx}-${li}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Numbered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (idx < lines.length && /^\d+[.)]\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^\d+[.)]\s+/, ""));
        idx++;
      }
      blocks.push(
        <ol key={`ol-${idx}`} className="list-decimal space-y-1 pl-4">
          {items.map((item, li) => (
            <li key={li} className="leading-relaxed">
              {renderInlineFormatting(item, sourceMap, `oli-${idx}-${li}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Normal paragraph
    blocks.push(
      <p key={`p-${idx}`} className="leading-relaxed">
        {renderInlineFormatting(trimmed, sourceMap, `pt-${idx}`)}
      </p>,
    );
    idx++;
  }

  return <div className="space-y-2">{blocks}</div>;
}

/**
 * Right-side AI Report Assistant panel.
 * - On desktop (lg+): sticky resizable right column with independent scroll + fixed bottom input.
 * - On tablet/mobile (<lg): rendered inside a slide-in right drawer by ReportPage.
 * Strictly grounded in the currently open report.
 */
export function ReportChatPanel({ doc, report, onClose, isWide, onToggleWide }: ReportChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => getReportChatHistory(doc.id));
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const sourceMap = useMemo(() => {
    const map = new Map<string, SourceReference>();
    for (const s of report.sources) map.set(s.id.toUpperCase(), s);
    return map;
  }, [report.sources]);

  useEffect(() => {
    setMessages(getReportChatHistory(doc.id));
    setInput("");
    setChatError(null);
  }, [doc.id]);

  useEffect(() => {
    if (messages.length > 0 || sending) {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [messages.length, sending]);

  const resetTextareaHeight = () => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleInputChange = (val: string) => {
    setInput(val);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 112)}px`;
    }
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setChatError(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    saveReportChatHistory(doc.id, nextHistory);
    setInput("");
    resetTextareaHeight();
    setSending(true);

    try {
      const res = await api.askReportAssistant(doc.id, {
        message: trimmed,
        history: messages.slice(-10).map((m) => ({ role: m.role, content: m.content })),
      });
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: res.reply,
        citations: res.citations,
        createdAt: new Date().toISOString(),
      };
      const updated = [...nextHistory, assistantMsg];
      setMessages(updated);
      saveReportChatHistory(doc.id, updated);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 404) {
        setChatError("Report chat endpoint (POST /api/research/:id/chat) is unavailable on the server.");
      } else {
        setChatError(err instanceof Error ? err.message : "Could not get a response from the assistant.");
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  return (
    <div
      className="flex h-full flex-col overflow-hidden rounded-[var(--radius-lg)] border"
      style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
    >
      {/* Fixed panel header */}
      <div
        className="flex shrink-0 items-start justify-between gap-2 border-b px-4 py-3.5"
        style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            <MessageSquareText className="h-4 w-4 shrink-0" style={{ color: "var(--accent-primary)" }} aria-hidden="true" />
            <span className="truncate">Ask AI About This Report</span>
          </div>
          <p className="mt-0.5 text-[11px] leading-snug" style={{ color: "var(--text-secondary)" }}>
            Restricted to {report.symbol}&apos;s report &amp; {report.sources.length} cited sources.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onToggleWide && (
            <button
              type="button"
              onClick={onToggleWide}
              aria-label={isWide ? "Restore chat width" : "Expand chat panel"}
              title={isWide ? "Restore width" : "Expand chat width"}
              className="hidden rounded p-1.5 hover:bg-[var(--bg-hover)] lg:inline-flex"
              style={{ color: "var(--text-secondary)" }}
            >
              {isWide ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          )}
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearReportChatHistory(doc.id);
                setMessages([]);
                setChatError(null);
              }}
              aria-label="Clear conversation"
              title="Clear conversation"
              className="rounded p-1.5 hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-muted)" }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI assistant panel"
            title="Close panel"
            className="rounded p-1.5 hover:bg-[var(--bg-hover)]"
            style={{ color: "var(--text-secondary)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Independent scrollable message area */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="space-y-3 py-2">
            <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              Ask follow-up questions to understand {report.companyName ?? report.symbol}&apos;s report in simpler terms.
            </p>
            <div className="space-y-1.5">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending}
                  onClick={() => void sendMessage(q)}
                  className="block w-full rounded-[var(--radius-md)] border px-3 py-2 text-left text-xs leading-snug transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => {
            const citedIds =
              m.role === "assistant"
                ? m.citations && m.citations.length > 0
                  ? m.citations
                  : extractInlineCitationIds(m.content, sourceMap)
                : [];
            const citedSources = citedIds
              .map((cid) => sourceMap.get(cid.toUpperCase()))
              .filter((s): s is SourceReference => Boolean(s));

            return (
              <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className="max-w-[92%] rounded-[var(--radius-md)] border px-3 py-2.5 text-[13px] leading-relaxed"
                  style={
                    m.role === "user"
                      ? {
                          backgroundColor: "var(--accent-primary)",
                          borderColor: "var(--accent-primary)",
                          color: "var(--accent-on-primary)",
                        }
                      : {
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-primary)",
                        }
                  }
                >
                  <div className="break-words">
                    {m.role === "assistant" ? (
                      renderFormattedAssistantReply(m.content, sourceMap)
                    ) : (
                      <span className="whitespace-pre-wrap">{m.content}</span>
                    )}
                  </div>

                  {m.role === "assistant" && citedSources.length > 0 && (
                    <div className="mt-2.5 space-y-1.5 border-t pt-2" style={{ borderColor: "var(--border-subtle)" }}>
                      <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                        Cited sources
                      </div>
                      <ul className="space-y-1">
                        {citedSources.map((src) => {
                          const resolved = resolveVerifiableSourceUrl(src, report.symbol);
                          const isFin = src.id.startsWith("F");
                          return (
                            <li key={src.id} className="flex items-start gap-1.5 text-[11px] leading-snug">
                              <a
                                href={`#source-${src.id}`}
                                className="mt-0.5 shrink-0 rounded-[var(--radius-sm)] border px-1 py-0.5 text-[10px] font-semibold tabular-nums leading-none"
                                style={{
                                  backgroundColor: isFin ? "var(--accent-primary-soft)" : "var(--bg-subtle)",
                                  borderColor: isFin ? "var(--accent-primary-border)" : "var(--border-subtle)",
                                  color: isFin ? "var(--accent-primary)" : "var(--text-secondary)",
                                }}
                                title={`Jump to ${src.id} in report`}
                              >
                                {src.id}
                              </a>
                              <a
                                href={resolved.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-w-0 flex-1 items-center gap-1 hover:underline"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                <span className="truncate">{src.title}</span>
                                <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" />
                              </a>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex justify-start">
            <div
              className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border px-3 py-2 text-xs"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Reading {report.symbol} report…
            </div>
          </div>
        )}

        {chatError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[var(--radius-md)] border p-3 text-xs leading-relaxed"
            style={{ backgroundColor: "var(--bear-bg)", borderColor: "var(--bear-border)", color: "var(--bear)" }}
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{chatError}</span>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Fixed bottom input composer — unified aligned input + send button */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t p-3"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div
          className="flex items-end gap-2 rounded-[var(--radius-md)] border px-2.5 py-1.5 transition-colors focus-within:border-[var(--accent-primary)] focus-within:ring-1 focus-within:ring-[var(--accent-primary)]"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor: "var(--border-strong)",
          }}
        >
          <label htmlFor="side-chat-input" className="sr-only">
            Ask a question about {report.symbol}&apos;s report
          </label>
          <textarea
            ref={textareaRef}
            id="side-chat-input"
            rows={1}
            value={input}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`Ask about ${report.symbol}…`}
            className="max-h-28 min-h-[32px] flex-1 resize-none bg-transparent py-1.5 text-xs leading-relaxed focus:outline-none focus-visible:outline-none"
            style={{ color: "var(--text-primary)" }}
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send question"
            title="Send question"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            style={{
              backgroundColor: "var(--accent-primary)",
              color: "var(--accent-on-primary)",
            }}
          >
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          </button>
        </div>
      </form>
    </div>
  );
}
