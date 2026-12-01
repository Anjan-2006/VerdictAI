interface BrandLogoProps {
  compact?: boolean;
}

/**
 * Consistent VerdictAI brand emblem (custom crisp scales-of-justice SVG + wordmark).
 * Matches `public/favicon.svg` and renders cleanly in both light and dark modes.
 */
export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={compact ? "h-7 w-7 shrink-0" : "h-8 w-8 shrink-0"}
      >
        <rect width="32" height="32" rx="7" fill="var(--accent-primary)" />
        <path
          d="M16 7.5v17M11.5 24.5h9M8.5 12l7.5-1.8 7.5 1.8M8.5 12l-2.4 5.6h4.8L8.5 12Zm15 0-2.4 5.6h4.8L23.5 12Z"
          stroke="var(--accent-on-primary)"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="leading-none">
        <span
          className={`block font-semibold tracking-tight ${compact ? "text-base" : "text-[17px]"}`}
          style={{ color: "var(--text-primary)" }}
        >
          VerdictAI
        </span>
        {!compact && (
          <span className="mt-0.5 block text-[11px] font-normal" style={{ color: "var(--text-muted)" }}>
            Equity research
          </span>
        )}
      </span>
    </span>
  );
}

