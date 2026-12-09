/**
 * Worker preparation helpers: destination link creation, LinkedIn comment hydration,
 * and template/follow-gate rendering.
 */

import { businessConfig } from "@/config/business.config";
import { linksService } from "@/modules/links/links.service";
import { automationsService } from "@/modules/automations/automations.service";
import { linkedinClient } from "@/channels/linkedin/client";
import { renderTemplate } from "@/core/templates";
import type { QuickReplyOption } from "@/core/rules";
import type { AccountCredentials, ChannelAdapter, InboundEvent } from "@/channels/types";
import type { AutomationRunRow } from "@/modules/runs/runs.service";
import type { RuntimeWorkspaceSettings } from "@/modules/settings/workspace-settings.service";

export interface PreparedDispatch {
  readonly linkUrl: string;
  readonly trackedLinkId: string | null;
  readonly event: InboundEvent;
  readonly messageToSend: string;
  readonly quickReplies?: readonly QuickReplyOption[];
}

export async function prepareWorkerDispatch(params: {
  run: AutomationRunRow;
  rule: {
    id: string;
    destination_ref: string;
    message_template: string;
    quick_replies?: QuickReplyOption[];
    follow_gate_enabled?: boolean;
    follow_gate_message?: string | null;
  };
  credentials: AccountCredentials;
  adapter: ChannelAdapter;
  wsSettings: RuntimeWorkspaceSettings;
  maxMessageLength: number;
}): Promise<PreparedDispatch> {
  const { run, rule, credentials, adapter, wsSettings, maxMessageLength } = params;

  const isDirectUrl =
    rule.destination_ref.startsWith("http://") || rule.destination_ref.startsWith("https://");
  const providerId = isDirectUrl ? "custom-url" : "anozik";

  let linkUrl = rule.destination_ref;
  let trackedLinkId: string | null = null;
  if (businessConfig.features.enableLinkTracking) {
    const createdLink = await linksService.createTrackedLink(
      run.workspace_id,
      rule.id,
      { providerId, value: rule.destination_ref },
      run.id,
    );
    trackedLinkId = createdLink.linkId;
    linkUrl = `${wsSettings.shortlinkBaseUrl.replace(/\/+$/, "")}/r/${createdLink.slug}`;
  } else {
    linkUrl = await automationsService.validateDestination(rule.destination_ref);
  }

  let resolvedCommentText = run.comment_text ?? "";
  if (
    credentials.platform === "linkedin" &&
    !resolvedCommentText &&
    run.post_id &&
    run.comment_id
  ) {
    try {
      const fetched = await linkedinClient.fetchComment(
        run.post_id,
        run.comment_id,
        credentials.decryptedAccessToken,
      );
      resolvedCommentText = fetched.message?.text ?? "";
    } catch {
      // Proceed cleanly when comment decoration & hydration are unavailable
    }
  }

  const event: InboundEvent = {
    channelId: credentials.platform,
    triggerType: run.trigger_type ?? "comment",
    accountId: credentials.accountId,
    commentId: run.comment_id,
    commenterId: run.commenter_id ?? "",
    commenterUsername: run.commenter_username ?? "",
    commentText: resolvedCommentText,
    postId: run.post_id,
    timestamp: new Date(run.created_at),
  };

  let messageToSend = renderTemplate(
    rule.message_template,
    {
      username: run.commenter_username ?? "",
      link: linkUrl,
      post_id: run.post_id,
      account_username: credentials.username,
    },
    wsSettings.disclosureText,
    maxMessageLength,
  );
  let quickReplies = rule.quick_replies;

  if (rule.follow_gate_enabled && adapter.checkUserFollows && event.commenterId) {
    const isFollowing = await adapter.checkUserFollows(credentials, event.commenterId);
    if (isFollowing === false) {
      messageToSend = renderTemplate(
        rule.follow_gate_message ||
          "Hey @{username}! Follow our page first and tap below to unlock your link.",
        { username: run.commenter_username ?? "", account_username: credentials.username },
        wsSettings.disclosureText,
        maxMessageLength,
      );
      quickReplies = [{ title: "I'm Following ✅", payload: `VERIFY_FOLLOW:${rule.id}` }];
    }
  }

  return { linkUrl, trackedLinkId, event, messageToSend, quickReplies };
}
