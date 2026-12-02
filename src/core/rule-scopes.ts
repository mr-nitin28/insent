/**
 * Pure core rule scope extraction and overlap detection.
 */

export type ScopeType = "specific" | "all" | "next_post" | "story";

export type ScopeInput =
  | string
  | null
  | {
      readonly scopeType?: ScopeType;
      readonly targetMediaIds?: readonly string[];
      readonly postScope?: string | null;
    };

export function extractScope(input: ScopeInput): { type: ScopeType; ids: string[] } {
  if (typeof input !== "object" || input === null) {
    return { type: input === null ? "all" : "specific", ids: input ? [input] : [] };
  }

  const specificIds: string[] = [];
  if (input.targetMediaIds && input.targetMediaIds.length > 0) {
    specificIds.push(...input.targetMediaIds);
  } else if (input.postScope) {
    specificIds.push(input.postScope);
  }

  const hasSpecificIds = specificIds.length > 0;
  let type: ScopeType = input.scopeType ?? (hasSpecificIds ? "specific" : "all");
  if (hasSpecificIds && (!input.scopeType || input.scopeType === "all")) {
    type = "specific";
  }

  return { type, ids: specificIds };
}

/**
 * Checks whether two post scopes overlap.
 */
export function doScopesOverlap(scopeA: ScopeInput, scopeB: ScopeInput): boolean {
  const normA = extractScope(scopeA);
  const normB = extractScope(scopeB);

  if (normA.type === "all" || normB.type === "all") return true;
  if (normA.type !== normB.type) return false;
  if (normA.ids.length === 0 || normB.ids.length === 0) return true;
  return normA.ids.some((id) => normB.ids.includes(id));
}
