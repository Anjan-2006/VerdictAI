import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Search, X } from "lucide-react";
import { searchCuratedCompanies, type CuratedCompany } from "../../data/companies";
import { CompanyLogo } from "./CompanyLogo";

interface CompanyAutocompleteProps {
  selected: CuratedCompany | null;
  onSelect: (company: CuratedCompany | null) => void;
  error?: string;
}

export function CompanyAutocomplete({ selected, onSelect, error }: CompanyAutocompleteProps) {
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  const [query, setQuery] = useState(selected ? `${selected.name} (${selected.symbol})` : "");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  // Sync displayed text if parent sets a company (e.g. clicking an example brief)
  useEffect(() => {
    if (selected) {
      setQuery(`${selected.name} (${selected.symbol})`);
      setOpen(false);
    }
  }, [selected]);

  // Close on click outside
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  const matches = open && query.trim().length >= 1 ? searchCuratedCompanies(query) : [];

  const handleChoose = (company: CuratedCompany) => {
    onSelect(company);
    setQuery(`${company.name} (${company.symbol})`);
    setOpen(false);
    setActiveIndex(0);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!open || matches.length === 0) {
      if (e.key === "Escape") setOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % matches.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + matches.length) % matches.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = matches[activeIndex];
      if (target) handleChoose(target);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <label htmlFor={inputId} className="block text-sm font-medium" style={{ color: "var(--text-primary)" }}>
        Company
      </label>

      <div className="relative">
        <span
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
          style={{ color: "var(--text-muted)" }}
        >
          {selected ? (
            <CompanyLogo symbol={selected.symbol} companyName={selected.name} size="sm" />
          ) : (
            <Search className="h-4 w-4" aria-hidden="true" />
          )}
        </span>

        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && query.trim().length >= 1}
          aria-controls={listboxId}
          aria-invalid={Boolean(error)}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onFocus={() => {
            if (query.trim().length >= 1 && !selected) setOpen(true);
          }}
          onChange={(e) => {
            const val = e.target.value;
            setQuery(val);
            if (selected) onSelect(null);
            setOpen(val.trim().length >= 1);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search company name or ticker (e.g. TCS, Reliance, NVIDIA, Apple)…"
          className={`w-full rounded-[var(--radius-md)] border py-2.5 pr-9 text-sm ${selected ? "pl-11 font-medium" : "pl-9"}`}
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: error ? "var(--bear)" : "var(--border-strong)",
            color: "var(--text-primary)",
          }}
        />

        {query && (
          <button
            type="button"
            aria-label="Clear company selection"
            onClick={() => {
              setQuery("");
              onSelect(null);
              setOpen(false);
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 hover:bg-[var(--bg-hover)]"
            style={{ color: "var(--text-muted)" }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Dropdown */}
        {open && query.trim().length >= 1 && (
          <div
            id={listboxId}
            role="listbox"
            className="absolute left-0 right-0 z-50 mt-1.5 max-h-72 overflow-y-auto rounded-[var(--radius-md)] border shadow-md"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
            }}
          >
            {matches.length === 0 ? (
              <div className="px-4 py-3 text-sm" style={{ color: "var(--text-secondary)" }}>
                No matching companies found in the curated list.
              </div>
            ) : (
              matches.map((company, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={company.symbol}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleChoose(company)}
                    className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm transition-colors"
                    style={{
                      backgroundColor: isActive ? "var(--accent-primary-soft)" : "transparent",
                      color: "var(--text-primary)",
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <CompanyLogo symbol={company.symbol} companyName={company.name} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{company.name}</span>
                        <span className="block text-xs tabular-nums" style={{ color: "var(--text-secondary)" }}>
                          {company.symbol}
                        </span>
                      </span>
                    </span>
                    <span
                      className="shrink-0 rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {company.exchange}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {error ? (
        <p className="text-xs" style={{ color: "var(--bear)" }}>
          {error}
        </p>
      ) : (
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          {selected
            ? `Selected: ${selected.name} · ${selected.symbol} (${selected.exchange})`
            : "Start typing to select from our curated list of Indian (NSE) and US (NASDAQ / NYSE) companies."}
        </p>
      )}
    </div>
  );
}

