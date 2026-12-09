/**
 * Automations service with 30-second in-memory rule caching,
 * rule overlap validation, destination verification, and full CRUD updates.
 */

import { supabaseAdmin } from "@/lib/supabase";
import {
  validateRuleOverlap,
  type AutomationRule,
  type ScopeType,
  type TriggerType,
  type MediaSnapshotItem,
  type QuickReplyOption,
} from "@/core/rules";
import type { MatchMode } from "@/core/matching";
import { destinationRegistry } from "@/destinations/registry";

interface CacheEntry {
  readonly rules: AutomationRule[];
  readonly expiresAt: number;
}

const ruleCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 30 * 1000;

interface AutomationRuleRow {
  id: string;
  workspace_id: string;
  account_id: string;
  name: string;
  priority: number;
  match_mode: string;
  keywords: string[];
  exclude_keywords?: string[];
  catch_all?: boolean;
  trigger_type?: string;
  scope_type?: string;
  target_media_ids?: string[];
  target_media_snapshot?: MediaSnapshotItem[];
  post_scope: string | null;
  destination_ref: string;
  message_template: string;
  public_reply_template: string | null;
  quick_replies?: QuickReplyOption[];
  follow_gate_enabled?: boolean;
  follow_gate_message?: string | null;
  delay_seconds?: number;
  followup_sequence_id?: string | null;
  channel_options?: Record<string, unknown>;
  status: string;
  version: number;
  created_at?: string;
}

const BASE_COLUMNS =
  "id, workspace_id, account_id, name, priority, match_mode, keywords, post_scope, destination_ref, message_template, public_reply_template, status, version, created_at";
const EXTENDED_COLUMNS = `${BASE_COLUMNS}, scope_type, target_media_ids, target_media_snapshot, trigger_type, exclude_keywords, catch_all, quick_replies, follow_gate_enabled, follow_gate_message, delay_seconds, followup_sequence_id, channel_options`;

function isMissingColumnError(err: { message: string; code?: string }): boolean {
  return (
    err.message.includes("does not exist") ||
    err.message.includes("schema cache") ||
    err.message.includes("Could not find") ||
    err.code === "42703" ||
    err.code === "PGRST204"
  );
}

function mapRowToRule(row: AutomationRuleRow): AutomationRule {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    accountId: row.account_id,
    name: row.name,
    priority: row.priority,
    matchMode: row.match_mode as MatchMode,
    keywords: row.keywords ?? [],
    excludeKeywords: row.exclude_keywords ?? [],
    catchAll: Boolean(row.catch_all),
    triggerType: (row.trigger_type as TriggerType) ?? "comment",
    scopeType: (row.scope_type as ScopeType) ?? (row.post_scope ? "specific" : "all"),
    targetMediaIds: row.target_media_ids ?? (row.post_scope ? [row.post_scope] : []),
    targetMediaSnapshot: row.target_media_snapshot ?? [],
    postScope: row.post_scope,
    destinationRef: row.destination_ref,
    messageTemplate: row.message_template,
    publicReplyTemplate: row.public_reply_template,
    quickReplies: row.quick_replies ?? [],
    followGateEnabled: Boolean(row.follow_gate_enabled),
    followGateMessage: row.follow_gate_message ?? null,
    delaySeconds: row.delay_seconds ?? 0,
    followupSequenceId: row.followup_sequence_id ?? null,
    channelOptions: row.channel_options ?? {},
    status: row.status as "active" | "paused",
    version: row.version,
    createdAt: row.created_at,
  };
}

export const automationsService = {
  async validateDestination(destinationRef: string): Promise<string> {
    const isDirectUrl =
      destinationRef.startsWith("http://") || destinationRef.startsWith("https://");
    const providerId = isDirectUrl ? "custom-url" : "anozik";
    const provider = destinationRegistry.get(providerId);
    const { url } = await provider.resolve({ providerId, value: destinationRef });
    return url;
  },

  async getActiveRulesForAccount(accountId: string): Promise<AutomationRule[]> {
    const cached = ruleCache.get(accountId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.rules;
    }

    let rows: AutomationRuleRow[] = [];
    const { data, error } = await supabaseAdmin
      .from("automation_rules")
      .select(EXTENDED_COLUMNS)
      .eq("account_id", accountId)
      .eq("status", "active")
      .order("priority", { ascending: true });

    if (error) {
      if (isMissingColumnError(error)) {
        const fb = await supabaseAdmin
          .from("automation_rules")
          .select(BASE_COLUMNS)
          .eq("account_id", accountId)
          .eq("status", "active")
          .order("priority", { ascending: true });
        if (fb.error) throw new Error(`Failed to load automation rules: ${fb.error.message}`);
        rows = (fb.data as AutomationRuleRow[]) ?? [];
      } else {
        throw new Error(`Failed to load automation rules: ${error.message}`);
      }
    } else {
      rows = (data as AutomationRuleRow[]) ?? [];
    }

    const rules = rows.map(mapRowToRule);
    ruleCache.set(accountId, { rules, expiresAt: Date.now() + CACHE_TTL_MS });
    return rules;
  },

  async createRule(candidate: Omit<AutomationRule, "id" | "version">): Promise<AutomationRule> {
    if (
      candidate.destinationRef.startsWith("http://") ||
      candidate.destinationRef.startsWith("https://")
    ) {
      await this.validateDestination(candidate.destinationRef);
    }

    const existingRules = await this.getActiveRulesForAccount(candidate.accountId);
    const candidateRule: AutomationRule = { ...candidate, id: "candidate", version: 1 };
    validateRuleOverlap(candidateRule, existingRules);

    const postScope = candidate.postScope ?? candidate.targetMediaIds?.[0] ?? null;
    const scopeType =
      candidate.scopeType ??
      (candidate.targetMediaIds?.length ? "specific" : postScope ? "specific" : "all");

    const baseInsert = {
      workspace_id: candidate.workspaceId,
      account_id: candidate.accountId,
      name: candidate.name,
      priority: candidate.priority,
      match_mode: candidate.matchMode,
      keywords: candidate.keywords,
      post_scope: postScope,
      destination_ref: candidate.destinationRef,
      message_template: candidate.messageTemplate,
      public_reply_template: candidate.publicReplyTemplate ?? null,
      status: candidate.status,
    };

    const extendedInsert = {
      ...baseInsert,
      scope_type: scopeType,
      target_media_ids: candidate.targetMediaIds ?? (postScope ? [postScope] : []),
      target_media_snapshot: candidate.targetMediaSnapshot ?? [],
      trigger_type: candidate.triggerType ?? "comment",
      exclude_keywords: candidate.excludeKeywords ?? [],
      catch_all: candidate.catchAll ?? false,
      quick_replies: candidate.quickReplies ?? [],
      follow_gate_enabled: candidate.followGateEnabled ?? false,
      follow_gate_message: candidate.followGateMessage ?? null,
      delay_seconds: candidate.delaySeconds ?? 0,
      followup_sequence_id: candidate.followupSequenceId ?? null,
      channel_options: candidate.channelOptions ?? {},
    };

    let row: AutomationRuleRow;
    const { data, error } = await supabaseAdmin
      .from("automation_rules")
      .insert(extendedInsert)
      .select()
      .single();

    if (error) {
      if (isMissingColumnError(error)) {
        const fb = await supabaseAdmin
          .from("automation_rules")
          .insert(baseInsert)
          .select()
          .single();
        if (fb.error) throw new Error(`Failed to create automation rule: ${fb.error.message}`);
        row = fb.data as AutomationRuleRow;
      } else {
        throw new Error(`Failed to create automation rule: ${error.message}`);
      }
    } else {
      row = data as AutomationRuleRow;
    }

    this.clearAccountCache(candidate.accountId);
    return mapRowToRule(row);
  },

  async pauseRulesForAccount(accountId: string): Promise<void> {
    const { error } = await supabaseAdmin
      .from("automation_rules")
      .update({ status: "paused", updated_at: new Date().toISOString() })
      .eq("account_id", accountId);

    if (error) throw new Error(`Failed to pause rules for account: ${error.message}`);
    this.clearAccountCache(accountId);
  },

  clearAccountCache(accountId: string): void {
    ruleCache.delete(accountId);
  },
};
