/**
 * Follow-up signal evaluation and enrollment state advancement helpers.
 */

import { supabaseAdmin } from "@/lib/supabase";
import {
  computeNextFollowupAt,
  shouldExecuteFollowupStep,
  transitionFollowupStatus,
  type FollowupActionMode,
  type FollowupConditionType,
  type FollowupEnrollmentStatus,
} from "@/core/followups";

export async function evaluateEnrollmentStepSignals(params: {
  conditionType: FollowupConditionType;
  trackedLinkId: string | null;
  stopOnLinkClick: boolean;
  stopOnReply: boolean;
  stopOnConversion: boolean;
}) {
  const [clicksRes, convRes] = params.trackedLinkId
    ? await Promise.all([
        supabaseAdmin
          .from("link_clicks")
          .select("id", { count: "exact", head: true })
          .eq("tracked_link_id", params.trackedLinkId)
          .eq("is_bot", false),
        supabaseAdmin
          .from("conversions")
          .select("id", { count: "exact", head: true })
          .eq("tracked_link_id", params.trackedLinkId),
      ])
    : [{ count: 0 }, { count: 0 }];

  return shouldExecuteFollowupStep(
    { conditionType: params.conditionType },
    {
      linkClicked: (clicksRes.count ?? 0) > 0,
      prospectReplied: false,
      converted: (convRes.count ?? 0) > 0,
      stopOnLinkClick: params.stopOnLinkClick,
      stopOnReply: params.stopOnReply,
      stopOnConversion: params.stopOnConversion,
    },
  );
}

export async function recordAndAdvanceEnrollment(params: {
  workspaceId: string;
  enrollmentId: string;
  sequenceId: string;
  currentStepOrder: number;
  stepId: string;
  actionMode: FollowupActionMode;
  deliveryStatus: "sent" | "skipped";
  reason: string;
  externalMessageId?: string;
}): Promise<void> {
  await supabaseAdmin.from("followup_deliveries").insert({
    workspace_id: params.workspaceId,
    enrollment_id: params.enrollmentId,
    step_id: params.stepId,
    action_mode: params.actionMode,
    status: params.deliveryStatus,
    external_message_id: params.externalMessageId ?? null,
    reason: params.reason,
  });

  const { data: nextStep } = await supabaseAdmin
    .from("followup_steps")
    .select("step_order, delay_minutes")
    .eq("sequence_id", params.sequenceId)
    .gt("step_order", params.currentStepOrder)
    .order("step_order", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (nextStep) {
    const nextAt = computeNextFollowupAt(new Date(), nextStep.delay_minutes);
    await supabaseAdmin
      .from("followup_enrollments")
      .update({
        status: transitionFollowupStatus("processing", "active"),
        current_step_order: nextStep.step_order,
        next_step_at: nextAt.toISOString(),
        claimed_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.enrollmentId);
    return;
  }

  await supabaseAdmin
    .from("followup_enrollments")
    .update({
      status: transitionFollowupStatus("processing", "completed"),
      claimed_at: null,
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.enrollmentId);
}

export async function updateEnrollmentTerminal(
  enrollmentId: string,
  status: FollowupEnrollmentStatus,
): Promise<void> {
  await supabaseAdmin
    .from("followup_enrollments")
    .update({
      status,
      claimed_at: null,
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", enrollmentId);
}
