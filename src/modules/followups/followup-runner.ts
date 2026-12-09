/**
 * Follow-up queue drainer using PostgreSQL FOR UPDATE SKIP LOCKED via claim_due_followups.
 */

import { supabaseAdmin } from "@/lib/supabase";
import { businessConfig } from "@/config/business.config";
import {
  transitionFollowupStatus,
  type FollowupActionMode,
  type FollowupConditionType,
  type FollowupEnrollmentStatus,
} from "@/core/followups";
import { getChannelCapabilities } from "@/core/channel-capabilities";
import { renderTemplate } from "@/core/templates";
import { accountsService } from "@/modules/accounts/accounts.service";
import { linksService } from "@/modules/links/links.service";
import { workspaceSettingsService } from "@/modules/settings/workspace-settings.service";
import { dispatchFollowupAction } from "./followup-dispatcher";
import {
  evaluateEnrollmentStepSignals,
  recordAndAdvanceEnrollment,
  updateEnrollmentTerminal,
} from "./followup-state";

interface EnrollmentRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly sequence_id: string;
  readonly account_id: string;
  readonly source_run_id: string;
  readonly source_tracked_link_id: string | null;
  readonly prospect_urn: string | null;
  readonly prospect_handle: string | null;
  readonly post_urn: string;
  readonly root_comment_urn: string;
  readonly current_step_order: number;
  readonly status: FollowupEnrollmentStatus;
}

interface StepRow {
  readonly id: string;
  readonly step_order: number;
  readonly action_mode: FollowupActionMode;
  readonly condition_type: FollowupConditionType;
  readonly message_template: string;
  readonly destination_ref: string | null;
}

export interface FollowupDrainResult {
  readonly claimed: number;
  readonly executed: number;
  readonly awaitingOperator: number;
  readonly cancelled: number;
  readonly delayed: number;
}

export const followupRunner = {
  async drainDueFollowups(batchSize = 20): Promise<FollowupDrainResult> {
    try {
      await supabaseAdmin.rpc("reap_stuck_followups", { timeout_seconds: 300 });
      const { data, error } = await supabaseAdmin.rpc("claim_due_followups", {
        batch_size: batchSize,
      });
      if (error || !data) {
        return { claimed: 0, executed: 0, awaitingOperator: 0, cancelled: 0, delayed: 0 };
      }

      const rows = data as EnrollmentRow[];
      let [executed, awaitingOperator, cancelled, delayed] = [0, 0, 0, 0];

      for (const row of rows) {
        const outcome = await this.processEnrollment(row);
        if (outcome === "executed") executed++;
        else if (outcome === "awaiting_operator") awaitingOperator++;
        else if (outcome === "cancelled") cancelled++;
        else if (outcome === "delayed") delayed++;
      }

      return { claimed: rows.length, executed, awaitingOperator, cancelled, delayed };
    } catch {
      return { claimed: 0, executed: 0, awaitingOperator: 0, cancelled: 0, delayed: 0 };
    }
  },

  async processEnrollment(
    enrollment: EnrollmentRow,
  ): Promise<"executed" | "awaiting_operator" | "cancelled" | "delayed" | "failed"> {
    const [wsSettings, appSettingsRes, accountCreds, seqRes, stepRes] = await Promise.all([
      workspaceSettingsService.getForWorkspace(enrollment.workspace_id),
      supabaseAdmin
        .from("app_settings")
        .select("kill_switch_active")
        .eq("workspace_id", enrollment.workspace_id)
        .maybeSingle(),
      accountsService.findById(enrollment.account_id),
      supabaseAdmin
        .from("followup_sequences")
        .select("status, stop_on_link_click, stop_on_reply, stop_on_conversion")
        .eq("id", enrollment.sequence_id)
        .maybeSingle(),
      supabaseAdmin
        .from("followup_steps")
        .select("*")
        .eq("sequence_id", enrollment.sequence_id)
        .eq("step_order", enrollment.current_step_order)
        .maybeSingle(),
    ]);

    if (
      appSettingsRes.data?.kill_switch_active ||
      !accountCreds ||
      seqRes.data?.status !== "active"
    ) {
      await this.reschedule(enrollment.id, 15);
      return "delayed";
    }

    const step = stepRes.data as StepRow | null;
    if (!step) {
      await updateEnrollmentTerminal(
        enrollment.id,
        transitionFollowupStatus("processing", "completed"),
      );
      return "executed";
    }

    const evalResult = await evaluateEnrollmentStepSignals({
      conditionType: step.condition_type,
      trackedLinkId: enrollment.source_tracked_link_id,
      stopOnLinkClick: Boolean(seqRes.data?.stop_on_link_click),
      stopOnReply: Boolean(seqRes.data?.stop_on_reply),
      stopOnConversion: Boolean(seqRes.data?.stop_on_conversion),
    });

    if (evalResult.cancelStatus) {
      await updateEnrollmentTerminal(
        enrollment.id,
        transitionFollowupStatus("processing", evalResult.cancelStatus),
      );
      return "cancelled";
    }

    if (!evalResult.shouldExecute && evalResult.skipStep) {
      await recordAndAdvanceEnrollment({
        workspaceId: enrollment.workspace_id,
        enrollmentId: enrollment.id,
        sequenceId: enrollment.sequence_id,
        currentStepOrder: enrollment.current_step_order,
        stepId: step.id,
        actionMode: step.action_mode,
        deliveryStatus: "skipped",
        reason: evalResult.reason,
      });
      return "executed";
    }

    let linkUrl = step.destination_ref ?? "";
    if (linkUrl && businessConfig.features.enableLinkTracking) {
      const providerId = linkUrl.startsWith("http") ? "custom-url" : "anozik";
      const { slug } = await linksService.createTrackedLink(
        enrollment.workspace_id,
        null,
        { providerId, value: linkUrl },
        enrollment.source_run_id,
      );
      linkUrl = `${wsSettings.shortlinkBaseUrl.replace(/\/+$/, "")}/r/${slug}`;
    }

    const caps = getChannelCapabilities(accountCreds.platform);
    const renderedText = renderTemplate(
      step.message_template,
      {
        username: enrollment.prospect_handle ?? "there",
        link: linkUrl,
        post_id: enrollment.post_urn,
        account_username: accountCreds.username,
      },
      undefined,
      caps.maxMessageLength,
    );

    const outcome = await dispatchFollowupAction({
      enrollment,
      stepId: step.id,
      stepOrder: step.step_order,
      actionMode: step.action_mode,
      accountCreds,
      renderedText,
      linkUrl,
    });

    if (outcome.type === "awaiting_operator") return "awaiting_operator";
    if (outcome.type === "delayed") {
      await this.reschedule(enrollment.id, outcome.delayMinutes);
      return "delayed";
    }
    if (outcome.type === "executed") {
      await recordAndAdvanceEnrollment({
        workspaceId: enrollment.workspace_id,
        enrollmentId: enrollment.id,
        sequenceId: enrollment.sequence_id,
        currentStepOrder: enrollment.current_step_order,
        stepId: step.id,
        actionMode: step.action_mode,
        deliveryStatus: "sent",
        reason: outcome.reason,
        externalMessageId: outcome.externalId,
      });
      return "executed";
    }

    await updateEnrollmentTerminal(enrollment.id, transitionFollowupStatus("processing", "failed"));
    return "failed";
  },

  async reschedule(enrollmentId: string, delayMinutes: number): Promise<void> {
    await supabaseAdmin
      .from("followup_enrollments")
      .update({
        status: transitionFollowupStatus("processing", "active"),
        next_step_at: new Date(Date.now() + delayMinutes * 60 * 1000).toISOString(),
        claimed_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", enrollmentId);
  },
};
