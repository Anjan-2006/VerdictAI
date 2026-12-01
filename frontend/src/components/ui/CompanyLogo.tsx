import { useEffect, useState } from "react";

interface CompanyLogoProps {
  symbol: string;
  companyName?: string | null;
  website?: string | null;
  imageUrl?: string | null;
  size?: "sm" | "md" | "lg";
}

function buildShortMonogram(symbol: string, companyName?: string | null): string {
  const baseTicker = symbol.split(".")[0]?.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (baseTicker && baseTicker.length <= 4) return baseTicker;

  // Build crisp initials from company name when ticker is long (e.g. HDFCBANK -> HB, RELIANCE -> RIL/RI)
  if (companyName) {
    const words = companyName
      .replace(/\b(limited|ltd|inc|corp|corporation|plc|holdings|company|co)\b/gi, "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (words.length >= 2) {
      return words
        .slice(0, 3)
        .map((w) => w[0])
        .join("")
        .toUpperCase();
    }
    if (words.length === 1 && words[0].length >= 2) {
      return words[0].slice(0, 3).toUpperCase();
    }
  }

  return (baseTicker || "?").slice(0, 4);
}

/**
 * Compact company emblem:
 * - Uses direct provider imageUrl (e.g. FMP PNG logo) when available and valid.
 * - Immediately renders a clean institutional monogram badge (company shortform) otherwise,
 *   avoiding unreliable third-party favicon scraping or generic placeholder icons.
 */
export function CompanyLogo({ symbol, companyName, imageUrl, size = "md" }: CompanyLogoProps) {
  const validDirectUrl = imageUrl && /^https?:\/\//i.test(imageUrl) ? imageUrl : null;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [validDirectUrl]);

  const monogram = buildShortMonogram(symbol, companyName);

  const boxDims =
    size === "sm"
      ? "h-6 w-7"
      : size === "lg"
        ? "h-10 w-10"
        : "h-8 w-8";

  const textSize =
    size === "sm"
      ? monogram.length >= 4
        ? "text-[8px] tracking-tighter"
        : monogram.length === 3
          ? "text-[9px] tracking-tight"
          : "text-[10px]"
      : size === "lg"
        ? monogram.length >= 4
          ? "text-[11px] tracking-tight"
          : "text-xs"
        : monogram.length >= 4
          ? "text-[9.5px] tracking-tighter"
          : "text-[11px]";

  if (!validDirectUrl || imgFailed) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-md)] border px-0.5 font-semibold leading-none select-none ${boxDims} ${textSize}`}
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
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-md)] border bg-white p-1 ${boxDims}`}
      style={{ borderColor: "var(--border-subtle)" }}
    >
      <img
        src={validDirectUrl}
        alt={`${companyName ?? symbol} logo`}
        className="h-full w-full object-contain"
        loading="lazy"
        onError={() => setImgFailed(true)}
        onLoad={(e) => {
          const img = e.currentTarget;
          if (img.naturalWidth > 0 && img.naturalWidth <= 16 && img.naturalHeight <= 16) {
            setImgFailed(true);
          }
        }}
      />
    </span>
  );
}
