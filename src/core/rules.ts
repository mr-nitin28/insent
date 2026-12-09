/**
 * Pure core rule evaluation, multi-trigger scoping, and collision prevention.
 */

import { matchKeyword, normalizeText, type MatchMode } from "./matching";
import { RuleOverlapError } from "./errors";
import { doScopesOverlap, extractScope, type ScopeType } from "./rule-scopes";

export { doScopesOverlap, extractScope, type ScopeType };
export type TriggerType = "comment" | "story_reply" | "dm" | "live_comment" | "comment_reply";

export interface QuickReplyOption {
  readonly title: string;
  readonly payload: string;
}

export interface MediaSnapshotItem {
  readonly id: string;
  readonly caption?: string;
  readonly permalink?: string;
  readonly mediaUrl?: string;
  readonly thumbnailUrl?: string;
  readonly mediaProductType?: "FEED" | "REELS" | "STORY";
  readonly timestamp?: string;
}

export interface AutomationRule {
  readonly id: string;
  readonly workspaceId: string;
  readonly accountId: string;
  readonly name: string;
  readonly priority: number;
  readonly matchMode: MatchMode;
  readonly keywords: readonly string[];
  readonly excludeKeywords?: readonly string[];
  readonly catchAll?: boolean;
  readonly triggerType?: TriggerType;
  readonly scopeType?: ScopeType;
  readonly targetMediaIds?: readonly string[];
  readonly targetMediaSnapshot?: readonly MediaSnapshotItem[];
  readonly postScope: string | null;
  readonly destinationRef: string;
  readonly messageTemplate: string;
  readonly publicReplyTemplate?: string | null;
  readonly quickReplies?: readonly QuickReplyOption[];
  readonly followGateEnabled?: boolean;
  readonly followGateMessage?: string | null;
  readonly delaySeconds?: number;
  readonly followupSequenceId?: string | null;
  readonly channelOptions?: Record<string, unknown>;
  readonly status: "active" | "paused";
  readonly version: number;
  readonly createdAt?: string;
}

export interface MatchedRuleResult {
  readonly rule: AutomationRule;
  readonly matchedKeyword: string;
  readonly matchPosition: number;
}

export interface RuleMatchContext {
  readonly triggerType?: TriggerType;
  readonly mediaTimestamp?: Date;
}

const MATCH_MODE_STRICTNESS: Record<MatchMode, number> = {
  exact: 1,
  whole_word: 2,
  contains: 3,
};

/**
 * Validates that a new or updated rule does not duplicate any keyword with overlapping scope and trigger.
 */
export function validateRuleOverlap(
  candidate: AutomationRule,
  existingRules: readonly AutomationRule[],
): void {
  const candTrigger = candidate.triggerType ?? "comment";

  for (const existing of existingRules) {
    if (existing.id === candidate.id) continue;
    if (existing.accountId !== candidate.accountId) continue;
    if ((existing.triggerType ?? "comment") !== candTrigger) continue;
    if (!doScopesOverlap(candidate, existing)) continue;

    for (const candKw of candidate.keywords) {
      const normCand = normalizeText(candKw);
      for (const existKw of existing.keywords) {
        if (normCand === normalizeText(existKw)) {
          throw new RuleOverlapError(
            candKw,
            candidate.postScope ?? candidate.targetMediaIds?.[0] ?? null,
          );
        }
      }
    }
  }
}

/**
 * Determines whether a rule applies to a specific postId, triggerType, and optional mediaTimestamp.
 */
export function isRuleApplicableToPost(
  rule: AutomationRule,
  postId: string,
  context?: RuleMatchContext,
): boolean {
  if (rule.status !== "active") return false;

  const expectedTrigger = rule.triggerType ?? "comment";
  const actualTrigger = context?.triggerType ?? "comment";
  if (expectedTrigger !== actualTrigger) return false;
  if (actualTrigger === "dm") return true;

  const { type, ids } = extractScope(rule);
  if (type === "all") return true;
  if (type === "next_post") {
    if (rule.createdAt && context?.mediaTimestamp) {
      return context.mediaTimestamp.getTime() >= new Date(rule.createdAt).getTime();
    }
    return true;
  }
  if (type === "specific" || type === "story") {
    return ids.length === 0 ? true : ids.includes(postId);
  }
  return false;
}

/**
 * Selects exactly one winning rule for an inbound comment/story/DM event.
 */
export function chooseRule(
  commentText: string,
  postId: string,
  rules: readonly AutomationRule[],
  context?: RuleMatchContext,
): MatchedRuleResult | null {
  const applicableRules = rules.filter((r) => isRuleApplicableToPost(r, postId, context));
  const candidates: (MatchedRuleResult & { readonly isCatchAll: boolean })[] = [];

  for (const rule of applicableRules) {
    const isExcluded = (rule.excludeKeywords ?? []).some(
      (ex) => matchKeyword(commentText, ex, "whole_word").matched,
    );
    if (isExcluded) continue;

    let matchedExplicit = false;
    for (const keyword of rule.keywords) {
      const result = matchKeyword(commentText, keyword, rule.matchMode);
      if (result.matched) {
        matchedExplicit = true;
        candidates.push({
          rule,
          matchedKeyword: keyword,
          matchPosition: result.position,
          isCatchAll: false,
        });
      }
    }

    if (!matchedExplicit && rule.catchAll && normalizeText(commentText).length > 0) {
      candidates.push({
        rule,
        matchedKeyword: "*",
        matchPosition: Number.MAX_SAFE_INTEGER,
        isCatchAll: true,
      });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const normA = extractScope(a.rule);
    const normB = extractScope(b.rule);
    const isSpecificA =
      (normA.type === "specific" || normA.type === "story") && normA.ids.includes(postId);
    const isSpecificB =
      (normB.type === "specific" || normB.type === "story") && normB.ids.includes(postId);

    if (isSpecificA !== isSpecificB) return isSpecificA ? -1 : 1;
    if (a.isCatchAll !== b.isCatchAll) return a.isCatchAll ? 1 : -1;
    if (a.rule.priority !== b.rule.priority) return a.rule.priority - b.rule.priority;

    const strictA = MATCH_MODE_STRICTNESS[a.rule.matchMode];
    const strictB = MATCH_MODE_STRICTNESS[b.rule.matchMode];
    if (strictA !== strictB) return strictA - strictB;

    if (a.matchPosition !== b.matchPosition) return a.matchPosition - b.matchPosition;
    return a.rule.id.localeCompare(b.rule.id);
  });

  const winner = candidates[0];
  if (!winner) return null;
  return {
    rule: winner.rule,
    matchedKeyword: winner.matchedKeyword,
    matchPosition: winner.matchPosition,
  };
}
