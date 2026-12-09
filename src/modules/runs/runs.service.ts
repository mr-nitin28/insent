/**
 * Runs service for queue management, atomic claim via SKIP LOCKED, and FSM-enforced status updates.
 */

import { supabaseAdmin } from "@/lib/supabase";
import { transitionRunStatus, type RunStatus } from "@/core/status-machine";
import type { TriggerType } from "@/core/rules";

export interface AutomationRunRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly account_id: string;
  readonly rule_id: string | null;
  readonly trigger_type?: TriggerType;
  readonly channel_platform?: string;
  readonly comment_id: string;
  readonly parent_comment_id?: string | null;
  readonly actor_urn?: string | null;
  readonly commenter_id: string | null;
  readonly commenter_username: string | null;
  readonly comment_text: string | null;
  readonly post_id: string;
  readonly status: RunStatus;
  readonly reason: string | null;
  readonly attempts: number;
  readonly run_at: string;
  readonly claimed_at: string | null;
  readonly sent_at: string | null;
  readonly message_id: string | null;
  readonly pii_expires_at?: string | null;
  readonly created_at: string;
}

export interface EnqueueRunInput {
  readonly workspaceId: string;
  readonly accountId: string;
  readonly ruleId: string;
  readonly triggerType?: TriggerType;
  readonly channelPlatform?: string;
  readonly commentId: string;
  readonly parentCommentId?: string | null;
  readonly actorUrn?: string | null;
  readonly commenterId: string;
  readonly commenterUsername: string;
  readonly commentText: string;
  readonly postId: string;
  readonly runAt?: Date;
  readonly piiExpiresAt?: Date;
}

export const runsService = {
  async enqueueRun(input: EnqueueRunInput): Promise<boolean> {
    const basePayload = {
      workspace_id: input.workspaceId,
      account_id: input.accountId,
      rule_id: input.ruleId,
      comment_id: input.commentId,
      commenter_id: input.commenterId,
      commenter_username: input.commenterUsername,
      comment_text: input.commentText,
      post_id: input.postId,
      status: "pending",
      attempts: 0,
      run_at: (input.runAt ?? new Date()).toISOString(),
    };

    const extendedPayload = {
      ...basePayload,
      trigger_type: input.triggerType ?? "comment",
      channel_platform: input.channelPlatform ?? "instagram",
      parent_comment_id: input.parentCommentId ?? null,
      actor_urn: input.actorUrn ?? null,
      pii_expires_at: input.piiExpiresAt ? input.piiExpiresAt.toISOString() : null,
    };

    let { error } = await supabaseAdmin.from("automation_runs").insert(extendedPayload);

    if (
      error &&
      (error.message.includes("does not exist") ||
        error.message.includes("trigger_type") ||
        error.code === "42703" ||
        error.code === "PGRST204")
    ) {
      const fb = await supabaseAdmin.from("automation_runs").insert(basePayload);
      error = fb.error;
    }

    if (error) {
      if (error.code === "23505") {
        return false;
      }
      throw new Error(`Failed to enqueue automation run: ${error.message}`);
    }

    return true;
  },

  async claimBatch(batchSize = 10, maxAgeSeconds = 561600): Promise<AutomationRunRow[]> {
    const { data, error } = await supabaseAdmin.rpc("claim_pending_runs", {
      batch_size: batchSize,
      max_age_seconds: maxAgeSeconds,
    });

    if (error) {
      throw new Error(`Failed to claim pending runs: ${error.message}`);
    }

    return (data as AutomationRunRow[]) ?? [];
  },

  async reapStuckRuns(timeoutSeconds = 300): Promise<number> {
    const { data, error } = await supabaseAdmin.rpc("reap_stuck_runs", {
      timeout_seconds: timeoutSeconds,
    });

    if (error) {
      throw new Error(`Failed to reap stuck runs: ${error.message}`);
    }

    return Number(data ?? 0);
  },

  async countRuleSendsToday(ruleId: string): Promise<number> {
    try {
      const startOfDay = new Date();
      startOfDay.setUTCHours(0, 0, 0, 0);

      const { count, error } = await supabaseAdmin
        .from("automation_runs")
        .select("id", { count: "exact", head: true })
        .eq("rule_id", ruleId)
        .eq("status", "sent")
        .gte("sent_at", startOfDay.toISOString());

      if (error) return 0;
      return count ?? 0;
    } catch {
      return 0;
    }
  },

  async markRunOutcome(
    runId: string,
    status: RunStatus,
    attempts: number,
    options?: {
      reason?: string | null;
      messageId?: string | null;
      nextRunAt?: Date | null;
      fromStatus?: RunStatus;
    },
  ): Promise<void> {
    if (options?.fromStatus) {
      transitionRunStatus(options.fromStatus, status);
    }

    const now = new Date().toISOString();
    const updatePayload: Record<string, unknown> = {
      status,
      attempts,
      updated_at: now,
      reason: options?.reason ?? null,
      message_id: options?.messageId ?? null,
    };

    if (status === "sent") {
      updatePayload.sent_at = now;
      updatePayload.claimed_at = null;
    } else if (status === "pending") {
      updatePayload.claimed_at = null;
      if (options?.nextRunAt) {
        updatePayload.run_at = options.nextRunAt.toISOString();
      }
    } else {
      updatePayload.claimed_at = null;
    }

    const { error } = await supabaseAdmin
      .from("automation_runs")
      .update(updatePayload)
      .eq("id", runId);

    if (error) {
      throw new Error(`Failed to update run outcome: ${error.message}`);
    }
  },
};
