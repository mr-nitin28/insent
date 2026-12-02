/**
 * Instagram webhook payload normalization and Meta API error classification helpers.
 */

import type { InboundEvent, SendResult } from "../types";
import { MetaApiError } from "./meta-client";
import { instagramWebhookSchema } from "./schemas";

export function mapInstagramSendError(err: unknown): SendResult {
  if (err instanceof MetaApiError) {
    if (err.code === 190) {
      return {
        type: "failed",
        permanent: true,
        requiresReauth: true,
        reason: "Instagram access token expired or revoked (Meta 190)",
      };
    }
    if (
      err.code === 368 ||
      err.message.toLowerCase().includes("deemed abusive") ||
      err.message.toLowerCase().includes("going too fast") ||
      err.message.toLowerCase().includes("blocked from using it")
    ) {
      return {
        type: "failed",
        permanent: true,
        isRestricted: true,
        reason:
          "Instagram policy restriction or velocity block encountered (Meta 368). All sends halted immediately to protect your account.",
      };
    }
    if (err.code === 4 || err.code === 17) {
      return {
        type: "retry",
        delaySeconds: 300,
        reason: `Meta rate limit encountered (Code ${err.code})`,
      };
    }
    if (err.code === 100 && (err.subcode === 10900 || err.message.includes("already"))) {
      return {
        type: "failed",
        permanent: true,
        isDuplicate: true,
        reason: "Comment has already been replied to on Meta platform",
      };
    }
    if (err.code === 1) {
      return {
        type: "unknown",
        reason: "Meta returned generic code 1; delivery unconfirmed. Resends halted.",
      };
    }
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    type: "unknown",
    reason: `Delivery outcome unconfirmed due to transport failure: ${message}`,
  };
}

export function normalizeInstagramPayload(channelId: string, payload: unknown): InboundEvent[] {
  const data = instagramWebhookSchema.parse(payload);
  const events: InboundEvent[] = [];

  for (const entry of data.entry) {
    const accountId = entry.id;
    for (const change of entry.changes) {
      if ((change.field === "comments" || change.field === "live_comments") && change.value) {
        const val = change.value;
        if (val.id && accountId) {
          events.push({
            channelId,
            triggerType: change.field === "live_comments" ? "live_comment" : "comment",
            accountId,
            commentId: val.id,
            commenterId: val.from?.id ?? "",
            commenterUsername: val.from?.username ?? "",
            commentText: val.text ?? "",
            postId: val.media?.id ?? "",
            parentId: val.parent_id ?? null,
            timestamp: val.created_time ? new Date(val.created_time * 1000) : new Date(),
            rawEvent: change,
          });
        }
      }
    }

    for (const msg of entry.messaging) {
      if (!accountId || msg.message?.is_echo) continue;

      const msgText = msg.message?.text || msg.postback?.payload || msg.postback?.title || "";
      const msgId = msg.message?.mid || msg.postback?.mid;
      if (!msgId) continue;

      const storyId = msg.message?.reply_to?.story?.id;
      events.push({
        channelId,
        triggerType: storyId ? "story_reply" : "dm",
        accountId,
        commentId: msgId,
        commenterId: msg.sender.id,
        commenterUsername: msg.sender.username ?? msg.sender.id,
        commentText: msgText,
        postId: storyId ?? "dm_thread",
        parentId: null,
        quickReplyPayload: msg.message?.quick_reply?.payload ?? msg.postback?.payload ?? null,
        timestamp: msg.timestamp ? new Date(msg.timestamp) : new Date(),
        rawEvent: msg,
      });
    }
  }
  return events;
}
