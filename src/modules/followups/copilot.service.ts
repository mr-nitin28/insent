/**
 * 1-Click HITL DM Copilot Queue service for operator-reviewed LinkedIn follow-ups.
 */

import { supabaseAdmin } from "@/lib/supabase";
import { isMissingSchemaError } from "@/lib/supabase-errors";
import {
  computeNextFollowupAt,
  transitionFollowupStatus,
  type FollowupEnrollmentStatus,
} from "@/core/followups";
import { outboundWebhookService } from "@/modules/webhooks/outbound-webhook.service";

export const copilotService = {
  async listCopilotQueue(workspaceId: string) {
    const { data, error } = await supabaseAdmin
      .from("followup_enrollments")
      .select("*, followup_sequences(name)")
      .eq("workspace_id", workspaceId)
      .eq("status", "awaiting_operator")
      .order("updated_at", { ascending: false })
      .limit(50);

    if (error) {
      if (isMissingSchemaError(error)) return [];
      throw new Error(`Failed to fetch Copilot queue: ${error.message}`);
    }
    return data ?? [];
  },

  async completeCopilotTask(
    workspaceId: string,
    enrollmentId: string,
    outcome: "sent_manually" | "skipped",
  ): Promise<{ status: FollowupEnrollmentStatus }> {
    const { data: enrollment, error } = await supabaseAdmin
      .from("followup_enrollments")
      .select("*")
      .eq("id", enrollmentId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();

    if (error || !enrollment) {
      throw new Error("Follow-up Copilot task not found");
    }

    const currentStatus = enrollment.status as FollowupEnrollmentStatus;
    if (currentStatus !== "awaiting_operator") {
      throw new Error(`Task is in '${currentStatus}' state and cannot be completed`);
    }

    const nowIso = new Date().toISOString();
    if (outcome === "skipped") {
      const target = transitionFollowupStatus(currentStatus, "cancelled_manual");
      const { data: updated } = await supabaseAdmin
        .from("followup_enrollments")
        .update({ status: target, completed_at: nowIso, updated_at: nowIso })
        .eq("id", enrollmentId)
        .eq("status", "awaiting_operator")
        .select("id")
        .maybeSingle();
      if (!updated) throw new Error("Follow-up task was already processed");
      await supabaseAdmin.from("followup_deliveries").insert({
        workspace_id: workspaceId,
        enrollment_id: enrollmentId,
        action_mode: "hitl_dm_copilot",
        status: "skipped",
        reason: "Skipped by operator",
      });
      return { status: target };
    }

    const { data: nextStep } = await supabaseAdmin
      .from("followup_steps")
      .select("step_order, delay_minutes")
      .eq("sequence_id", enrollment.sequence_id)
      .gt("step_order", enrollment.current_step_order)
      .order("step_order", { ascending: true })
      .limit(1)
      .maybeSingle();

    const targetStatus = transitionFollowupStatus(currentStatus, nextStep ? "active" : "completed");
    const updatePatch = nextStep
      ? {
          status: targetStatus,
          current_step_order: nextStep.step_order,
          next_step_at: computeNextFollowupAt(new Date(), nextStep.delay_minutes).toISOString(),
          rendered_draft: null,
          updated_at: nowIso,
        }
      : { status: targetStatus, completed_at: nowIso, updated_at: nowIso };

    const { data: updated } = await supabaseAdmin
      .from("followup_enrollments")
      .update(updatePatch)
      .eq("id", enrollmentId)
      .eq("status", "awaiting_operator")
      .select("id")
      .maybeSingle();
    if (!updated) throw new Error("Follow-up task was already processed");

    await supabaseAdmin.from("followup_deliveries").insert({
      workspace_id: workspaceId,
      enrollment_id: enrollmentId,
      action_mode: "hitl_dm_copilot",
      status: "sent",
      reason: "Dispatched manually via LinkedIn 1-Click Copilot",
    });

    void outboundWebhookService.emit(workspaceId, "followup.sent", {
      enrollmentId,
      prospectHandle: enrollment.prospect_handle,
      postUrn: enrollment.post_urn,
    });

    return { status: targetStatus };
  },
};
