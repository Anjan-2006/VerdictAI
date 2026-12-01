/**
 * Removes citation ids that are not in the source catalog. Walks the object
 * recursively and filters every `sourceIds` array, so an LLM can never attach a
 * fabricated source to a claim.
 */
export function sanitizeCitations<T>(value: T, validIds: ReadonlySet<string>): { value: T; removed: string[] } {
  const removed: string[] = [];

  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        if (key === "sourceIds" && Array.isArray(child)) {
          const kept = [
            ...new Set(
              child
                .filter((id): id is string => typeof id === "string")
                .map((id) => id.trim().replace(/^\[|\]$/g, "").toUpperCase()),
            ),
          ];
          out[key] = kept.filter((id) => {
            const ok = validIds.has(id);
            if (!ok) removed.push(id);
            return ok;
          });
        } else {
          out[key] = walk(child);
        }
      }
      return out;
    }
    return node;
  };

  return { value: walk(value) as T, removed };
}

/** Collects all cited ids from an object (used to build the report's source list). */
export function collectCitations(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => collectCitations(v, into));
  else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (key === "sourceIds" && Array.isArray(child)) child.forEach((id) => typeof id === "string" && into.add(id));
      else collectCitations(child, into);
    }
  }
  return into;
}

export interface CitationAudit {
  totalClaimSlots: number;
  citedClaimSlots: number;
  uncitedClaimSlots: number;
  uncitedPaths: string[];
}

/**
 * Audits all `sourceIds` arrays across agent outputs so uncited claims are
 * transparently reported rather than silently presented as verified.
 */
export function auditCitations(value: unknown, prefix = ""): CitationAudit {
  let totalClaimSlots = 0;
  let citedClaimSlots = 0;
  const uncitedPaths: string[] = [];

  const walk = (node: unknown, path: string): void => {
    if (Array.isArray(node)) {
      node.forEach((v, idx) => walk(v, `${path}[${idx}]`));
    } else if (node && typeof node === "object") {
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        if (key === "sourceIds" && Array.isArray(child)) {
          totalClaimSlots += 1;
          if (child.length > 0) citedClaimSlots += 1;
          else uncitedPaths.push(path || "(root)");
        } else {
          walk(child, path ? `${path}.${key}` : key);
        }
      }
    }
  };

  walk(value, prefix);
  return {
    totalClaimSlots,
    citedClaimSlots,
    uncitedClaimSlots: totalClaimSlots - citedClaimSlots,
    uncitedPaths,
  };
}
