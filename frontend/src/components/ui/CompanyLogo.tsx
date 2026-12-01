import { useEffect, useMemo, useState } from "react";
import { findCuratedCompany } from "../../data/companies";

interface CompanyLogoProps {
  symbol: string;
  companyName?: string | null;
  website?: string | null;
  imageUrl?: string | null;
  size?: "sm" | "md" | "lg";
}

function extractDomain(website?: string | null): string | null {
  if (!website) return null;
  try {
    return new URL(website).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * Compact company logo with ordered fallback chain:
 *   1. Provider image URL (e.g. FMP profile.image)
 *   2. icon.horse high-res domain icon
 *   3. DuckDuckGo domain icon
 *   4. Clean institutional monogram badge (never a generic globe or broken icon)
 */
export function CompanyLogo({ symbol, companyName, website, imageUrl, size = "md" }: CompanyLogoProps) {
  const candidates = useMemo(() => {
    const curated = findCuratedCompany(symbol);
    const domain = curated?.domain ?? extractDomain(website);
    const list: string[] = [];
    if (imageUrl && /^https?:\/\//.test(imageUrl)) list.push(imageUrl);
    if (domain) {
      list.push(`https://icon.horse/icon/${encodeURIComponent(domain)}`);
      list.push(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`);
    }
    return list;
  }, [symbol, website, imageUrl]);

  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [candidates]);

  const dims =
    size === "sm"
      ? "h-6 w-6 text-[10px]"
      : size === "lg"
        ? "h-10 w-10 text-xs"
        : "h-8 w-8 text-[11px]";

  const monogram = (symbol.split(".")[0] || companyName || "?").slice(0, 3).toUpperCase();
  const src = candidates[idx];

  if (!src) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center rounded-[var(--radius-md)] border font-semibold tracking-tight ${dims}`}
        style={{
          backgroundColor: "var(--accent-primary-soft)",
          borderColor: "var(--accent-primary-border)",
          color: "var(--accent-primary)",
        }}
      >
        {monogram}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-md)] border bg-white p-1 ${dims}`}
      style={{ borderColor: "var(--border-subtle)" }}
    >
      <img
        src={src}
        alt={`${companyName ?? symbol} logo`}
        className="h-full w-full object-contain"
        loading="lazy"
        onError={() => setIdx((prev) => prev + 1)}
        onLoad={(e) => {
          // Reject tiny 16x16 generic placeholder icons
          const img = e.currentTarget;
          if (img.naturalWidth > 0 && img.naturalWidth <= 16 && img.naturalHeight <= 16) {
            setIdx((prev) => prev + 1);
          }
        }}
      />
    </span>
  );
}
