/**
 * LinkedIn webhook payload normalizer and API error classification helpers.
 */

import type { InboundEvent, SendResult } from "../types";
import { LinkedInApiError } from "./http";
import { linkedInWebhookSchema } from "./schemas";

const IGNORED_ACTIONS = new Set([
  "LIKE",
  "SHARE",
  "SHARE_MENTION",
  "ADMIN_COMMENT",
  "COMMENT_DELETE",
  "COMMENT_EDIT",
]);

function extractShortHandle(actorUrn: string | undefined): string {
  if (!actorUrn) return "linkedin_member";
  const last = actorUrn.split(":").pop();
  return last || "linkedin_member";
}

export function normalizeLinkedInPayload(channelId: string, payload: unknown): InboundEvent[] {
  const data = linkedInWebhookSchema.parse(payload);
  if (data.type !== "ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS") {
    return [];
  }

  const events: InboundEvent[] = [];
  for (const notif of data.notifications) {
    if (IGNORED_ACTIONS.has(notif.action) || notif.action !== "COMMENT") {
      continue;
    }

    const comment = notif.decoratedGeneratedActivity?.comment;
    const commentId =
      notif.generatedActivity || comment?.entity || comment?.id || String(notif.notificationId);
    const postId = notif.sourcePost || comment?.object || "";
    const actorUrn = comment?.owner || comment?.actor || comment?.created?.actor || "";

    if (!commentId || !postId || !notif.organizationalEntity) {
      continue;
    }

    // Loop guard: drop comments authored by the Organization itself
    if (actorUrn && actorUrn === notif.organizationalEntity) {
      continue;
    }

    const timestampMs = comment?.created?.time ?? notif.lastModifiedAt ?? Date.now();
    const isNestedReply = Boolean(comment?.parentComment);

    events.push({
      channelId,
      triggerType: isNestedReply ? "comment_reply" : "comment",
      accountId: notif.organizationalEntity,
      commentId,
      commenterId: actorUrn,
      commenterUsername: extractShortHandle(actorUrn),
      commentText: comment?.message?.text ?? "",
      postId,
      parentId: comment?.parentComment ?? null,
      timestamp: new Date(timestampMs),
      rawEvent: notif,
    });
  }

  return events;
}

export function mapLinkedInSendError(err: unknown): SendResult {
  if (err instanceof LinkedInApiError) {
    if (err.status === 401) {
      return {
        type: "failed",
        permanent: true,
        requiresReauth: true,
        reason: "LinkedIn OAuth access token expired or revoked (HTTP 401)",
      };
    }

    if (err.status === 403) {
      return {
        type: "failed",
        permanent: true,
        isRestricted: true,
        reason: `LinkedIn permission denied or policy safeguard triggered (HTTP 403): ${err.message}`,
      };
    }

    if (err.status === 429) {
      return {
        type: "retry",
        delaySeconds: err.retryAfterSeconds ?? 300,
        reason: `LinkedIn rate limit reached (HTTP 429): ${err.message}`,
      };
    }

    if (err.status === 409) {
      return {
        type: "failed",
        permanent: true,
        isDuplicate: true,
        reason: "Comment reply already exists on LinkedIn",
      };
    }

    if (err.status === 400 || err.status === 404 || err.status === 422) {
      return {
        type: "failed",
        permanent: true,
        reason: `Unrecoverable LinkedIn API error (${err.status}): ${err.message}`,
      };
    }
  }

  const message = err instanceof Error ? err.message : String(err);
  return {
    type: "unknown",
    reason: `LinkedIn delivery outcome unconfirmed due to transport failure: ${message}`,
  };
}
