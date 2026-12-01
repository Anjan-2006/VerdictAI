export function CitationPills({ ids }: { ids?: string[] }) {
  if (!ids || ids.length === 0) return null;
  return (
    <span className="ml-1.5 inline-flex flex-wrap gap-1 align-baseline">
      {ids.map((id) => {
        const isFinancial = id.startsWith("F");
        return (
          <a
            key={id}
            href={`#source-${id}`}
            className="inline-flex items-center rounded-[var(--radius-sm)] border px-1.5 py-0.5 text-[11px] font-medium tabular-nums leading-none transition-opacity hover:opacity-80"
            style={{
              backgroundColor: isFinancial ? "var(--accent-primary-soft)" : "var(--bg-subtle)",
              borderColor: isFinancial ? "var(--accent-primary-border)" : "var(--border-subtle)",
              color: isFinancial ? "var(--accent-primary)" : "var(--text-secondary)",
            }}
            title={`Jump to source ${id}`}
          >
            {id}
          </a>
        );
      })}
    </span>
  );
}

