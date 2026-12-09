/**
 * Follow-up step dispatcher handling comment_reply, hitl_dm_copilot, outbound_webhook, and partner_dm_api.
 */

import { supabaseAdmin } from "@/lib/supabase";
import { getChannelCapabilities } from "@/core/channel-capabilities";
import { transitionFollowupStatus, type FollowupActionMode } from "@/core/followups";
import { evaluateDailyThrottle, evaluateThrottle } from "@/core/throttle";
import { accountsService } from "@/modules/accounts/accounts.service";
import { outboundWebhookService } from "@/modules/webhooks/outbound-webhook.service";
import { channelRegistry } from "@/channels/registry";
import type { AccountCredentials } from "@/channels/types";
import { resolveLinkedInMessageTransport } from "@/channels/linkedin/message-transport";

export interface DispatchEnrollmentContext {
  readonly id: string;
  readonly workspace_id: string;
  readonly sequence_id: string;
  readonly prospect_urn: string | null;
  readonly prospect_handle: string | null;
  readonly post_urn: string;
  readonly root_comment_urn: string;
}

export type DispatchOutcome =
  | { readonly type: "executed"; readonly reason: string; readonly externalId?: string }
  | { readonly type: "awaiting_operator" }
  | { readonly type: "delayed"; readonly delayMinutes: number }
  | { readonly type: "failed"; readonly reason: string };

export async function dispatchFollowupAction(params: {
  enrollment: DispatchEnrollmentContext;
  stepId: string;
  stepOrder: number;
  actionMode: FollowupActionMode;
  accountCreds: AccountCredentials;
  renderedText: string;
  linkUrl: string;
}): Promise<DispatchOutcome> {
  const { enrollment, stepOrder, actionMode, accountCreds, renderedText, linkUrl } = params;
  const caps = getChannelCapabilities(accountCreds.platform);

  if (actionMode === "hitl_dm_copilot" || actionMode === "partner_dm_api") {
    const transport = resolveLinkedInMessageTransport(
      actionMode === "partner_dm_api" ? "official_partner_api" : "hitl_dm_copilot",
    );
    const dispatch = await transport.dispatchFollowup(accountCreds, {
      enrollmentId: enrollment.id,
      prospectUrn: enrollment.prospect_urn,
      prospectHandle: enrollment.prospect_handle,
      postUrn: enrollment.post_urn,
      rootCommentUrn: enrollment.root_comment_urn,
      renderedText,
      trackedLinkUrl: linkUrl || undefined,
    });

    if (dispatch.status === "awaiting_operator") {
      await supabaseAdmin
        .from("followup_enrollments")
        .update({
          status: transitionFollowupStatus("processing", "awaiting_operator"),
          rendered_draft: renderedText,
          operator_notified_at: new Date().toISOString(),
          claimed_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", enrollment.id);

      void outboundWebhookService.emit(enrollment.workspace_id, "followup.ready", {
        enrollmentId: enrollment.id,
        prospectHandle: enrollment.prospect_handle,
        postUrn: enrollment.post_urn,
        draft: renderedText,
      });
      return { type: "awaiting_operator" };
    }
    return { type: "failed", reason: dispatch.reason };
  }

  if (actionMode === "outbound_webhook") {
    await outboundWebhookService.emit(enrollment.workspace_id, "followup.ready", {
      enrollmentId: enrollment.id,
      stepOrder,
      prospectUrn: enrollment.prospect_urn,
      prospectHandle: enrollment.prospect_handle,
      message: renderedText,
    });
    return { type: "executed", reason: "Delivered to outbound webhook" };
  }

  const [hourly, daily] = await Promise.all([
    accountsService.countSendsInLastHour(accountCreds.id),
    accountsService.countSendsToday(accountCreds.id),
  ]);
  const hCheck = evaluateThrottle(hourly, caps.defaultHourlyCap);
  const dCheck = evaluateDailyThrottle(daily, caps.defaultDailyCap);
  if (hCheck.action === "delay" || dCheck.action === "delay") {
    return { type: "delayed", delayMinutes: 15 };
  }

  const adapter = channelRegistry.get(accountCreds.platform);
  const res = await adapter.send(
    accountCreds,
    {
      channelId: accountCreds.platform,
      triggerType: "comment_reply",
      accountId: accountCreds.accountId,
      commentId: enrollment.root_comment_urn,
      commenterId: enrollment.prospect_urn ?? "",
      commenterUsername: enrollment.prospect_handle ?? "",
      commentText: "",
      postId: enrollment.post_urn,
      timestamp: new Date(),
    },
    renderedText,
  );

  if (res.type === "sent") {
    return {
      type: "executed",
      reason: "Nested thread follow-up posted",
      externalId: res.messageId,
    };
  }
  if (res.type === "retry") {
    return { type: "delayed", delayMinutes: Math.max(1, Math.ceil(res.delaySeconds / 60)) };
  }
  return { type: "failed", reason: res.reason };
}
