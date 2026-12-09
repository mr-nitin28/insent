/**
 * Follow-up sequences CRUD, idempotent enrollment, and signal-based auto-cancellation.
 */

import { supabaseAdmin } from "@/lib/supabase";
import { isMissingSchemaError } from "@/lib/supabase-errors";
import {
  computeNextFollowupAt,
  type FollowupActionMode,
  type FollowupConditionType,
} from "@/core/followups";
import { getChannelCapabilities } from "@/core/channel-capabilities";

export interface FollowupStepInput {
  readonly stepOrder: number;
  readonly actionMode: FollowupActionMode;
  readonly delayMinutes: number;
  readonly conditionType: FollowupConditionType;
  readonly messageTemplate: string;
  readonly destinationRef?: string | null;
}

export interface CreateSequenceInput {
  readonly workspaceId: string;
  readonly accountId: string;
  readonly name: string;
  readonly stopOnLinkClick?: boolean;
  readonly stopOnReply?: boolean;
  readonly stopOnConversion?: boolean;
  readonly steps: readonly FollowupStepInput[];
}

export const followupsService = {
  async listSequences(workspaceId: string) {
    const { data, error } = await supabaseAdmin
      .from("followup_sequences")
      .select("*, followup_steps(*)")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false });

    if (error) {
      if (isMissingSchemaError(error)) return [];
      throw new Error(`Failed to list follow-up sequences: ${error.message}`);
    }
    return data ?? [];
  },

  async createSequence(input: CreateSequenceInput) {
    if (!input.steps.length) {
      throw new Error("At least one follow-up step is required");
    }

    const { data: seq, error: seqErr } = await supabaseAdmin
      .from("followup_sequences")
      .insert({
        workspace_id: input.workspaceId,
        account_id: input.accountId,
        name: input.name.trim(),
        stop_on_link_click: input.stopOnLinkClick ?? true,
        stop_on_reply: input.stopOnReply ?? true,
        stop_on_conversion: input.stopOnConversion ?? true,
        status: "active",
      })
      .select("*")
      .single();

    if (seqErr || !seq) {
      throw new Error(`Failed to create follow-up sequence: ${seqErr?.message}`);
    }

    const stepRows = input.steps.map((s, idx) => ({
      sequence_id: seq.id,
      workspace_id: input.workspaceId,
      step_order: s.stepOrder || idx + 1,
      action_mode: s.actionMode,
      delay_minutes: Math.max(0, Math.min(s.delayMinutes, 43200)),
      condition_type: s.conditionType,
      message_template: s.messageTemplate.trim(),
      destination_ref: s.destinationRef?.trim() || null,
    }));

    const { data: steps, error: stepErr } = await supabaseAdmin
      .from("followup_steps")
      .insert(stepRows)
      .select("*");

    if (stepErr) throw new Error(`Failed to create follow-up steps: ${stepErr.message}`);
    return { ...seq, followup_steps: steps ?? [] };
  },

  async deleteSequence(workspaceId: string, sequenceId: string): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from("followup_sequences")
      .delete()
      .eq("id", sequenceId)
      .eq("workspace_id", workspaceId)
      .select("id")
      .maybeSingle();

    if (error) throw new Error(`Failed to delete sequence: ${error.message}`);
    return Boolean(data);
  },

  async enrollFromRun(params: {
    workspaceId: string;
    sequenceId: string;
    accountId: string;
    platform: string;
    sourceRunId: string;
    trackedLinkId?: string | null;
    prospectUrn?: string | null;
    prospectHandle?: string | null;
    postUrn: string;
    rootCommentUrn: string;
  }): Promise<boolean> {
    try {
      const { data: seq } = await supabaseAdmin
        .from("followup_sequences")
        .select("id, status")
        .eq("id", params.sequenceId)
        .eq("status", "active")
        .maybeSingle();
      if (!seq) return false;

      const { data: firstStep } = await supabaseAdmin
        .from("followup_steps")
        .select("step_order, delay_minutes")
        .eq("sequence_id", params.sequenceId)
        .order("step_order", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (!firstStep) return false;

      const caps = getChannelCapabilities(params.platform);
      const piiExpiresAt = new Date(Date.now() + caps.piiRetentionHours * 3600 * 1000);
      const nextStepAt = computeNextFollowupAt(new Date(), firstStep.delay_minutes);

      const { error } = await supabaseAdmin.from("followup_enrollments").insert({
        workspace_id: params.workspaceId,
        sequence_id: params.sequenceId,
        account_id: params.accountId,
        source_run_id: params.sourceRunId,
        source_tracked_link_id: params.trackedLinkId ?? null,
        prospect_urn: params.prospectUrn ?? null,
        prospect_handle: params.prospectHandle ?? null,
        post_urn: params.postUrn,
        root_comment_urn: params.rootCommentUrn,
        current_step_order: firstStep.step_order,
        status: "active",
        next_step_at: nextStepAt.toISOString(),
        pii_expires_at: piiExpiresAt.toISOString(),
      });

      return !error;
    } catch {
      return false;
    }
  },

  async handleLinkClicked(trackedLinkId: string): Promise<void> {
    try {
      const { data: enrollments } = await supabaseAdmin
        .from("followup_enrollments")
        .select("id, followup_sequences(stop_on_link_click)")
        .eq("source_tracked_link_id", trackedLinkId)
        .in("status", ["active", "awaiting_operator"]);

      for (const row of enrollments ?? []) {
        const seq = row.followup_sequences as unknown as { stop_on_link_click?: boolean } | null;
        if (seq?.stop_on_link_click) {
          await supabaseAdmin
            .from("followup_enrollments")
            .update({
              status: "cancelled_clicked",
              completed_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", row.id);
        }
      }
    } catch {
      // Non-blocking auto-stop hook
    }
  },

  async handleConversion(trackedLinkId: string): Promise<void> {
    try {
      await supabaseAdmin
        .from("followup_enrollments")
        .update({
          status: "cancelled_converted",
          completed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("source_tracked_link_id", trackedLinkId)
        .in("status", ["active", "awaiting_operator"]);
    } catch {
      // Non-blocking auto-stop hook
    }
  },

  async handleProspectReplied(accountId: string, parentCommentUrn: string): Promise<void> {
    try {
      const { data: enrollments } = await supabaseAdmin
        .from("followup_enrollments")
        .select("id, followup_sequences(stop_on_reply)")
        .eq("account_id", accountId)
        .eq("root_comment_urn", parentCommentUrn)
        .in("status", ["active", "awaiting_operator"]);

      for (const row of enrollments ?? []) {
        const seq = row.followup_sequences as unknown as { stop_on_reply?: boolean } | null;
        if (seq?.stop_on_reply !== false) {
          await supabaseAdmin
            .from("followup_enrollments")
            .update({
              status: "cancelled_replied",
              completed_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", row.id);
        }
      }
    } catch {
      // Non-blocking auto-stop hook
    }
  },
};
