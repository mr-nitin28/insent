/**
 * Instagram Channel Adapter implementing ChannelAdapter interface.
 */

import type {
  ChannelAdapter,
  InboundEvent,
  AccountCredentials,
  SendResult,
  ConnectedAccount,
  RefreshResult,
  SendMessageOptions,
} from "../types";
import { verifyInstagramSignature } from "./signature";
import { metaClient, MetaApiError } from "./meta-client";
import { instagramWebhookSchema, type InstagramWebhookPayload } from "./schemas";
import { mapInstagramSendError, normalizeInstagramPayload } from "./normalizer";

export class InstagramChannelAdapter implements ChannelAdapter {
  public readonly id = "instagram";
  public readonly supportsSeparatePublicReply = true;

  async verifyAndParse(req: Request): Promise<InstagramWebhookPayload> {
    const rawBody = await req.text();
    const signature = req.headers.get("x-hub-signature-256");

    if (!verifyInstagramSignature(rawBody, signature)) {
      throw new Error("Invalid Meta webhook signature");
    }

    try {
      return instagramWebhookSchema.parse(JSON.parse(rawBody));
    } catch {
      throw new Error("Invalid JSON webhook payload");
    }
  }

  normalize(payload: unknown): InboundEvent[] {
    return normalizeInstagramPayload(this.id, payload);
  }

  async send(
    account: AccountCredentials,
    event: InboundEvent,
    text: string,
    options?: SendMessageOptions,
  ): Promise<SendResult> {
    try {
      const isDirectThread = event.triggerType === "dm" || event.triggerType === "story_reply";
      const recipient = isDirectThread
        ? { id: event.commenterId }
        : { comment_id: event.commentId };
      const res = await metaClient.sendMessage(
        account.accountId,
        recipient,
        text,
        account.decryptedAccessToken,
        options?.quickReplies,
      );
      return { type: "sent", messageId: res.message_id ?? `msg_${Date.now()}` };
    } catch (err: unknown) {
      return mapInstagramSendError(err);
    }
  }

  async replyPublicly(
    account: AccountCredentials,
    event: InboundEvent,
    text: string,
  ): Promise<SendResult> {
    if (event.triggerType === "dm" || event.triggerType === "story_reply") {
      return { type: "failed", permanent: true, reason: "Public replies only apply to comments" };
    }
    try {
      const res = await metaClient.replyToCommentPublicly(
        event.commentId,
        text,
        account.decryptedAccessToken,
      );
      return { type: "sent", messageId: res.id };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { type: "failed", permanent: false, reason: `Public reply failed: ${message}` };
    }
  }

  async checkUserFollows(account: AccountCredentials, userId: string): Promise<boolean | null> {
    return metaClient.checkUserFollowsBusiness(userId, account.decryptedAccessToken);
  }

  connectUrl(state: string): string {
    return metaClient.buildAuthorizeUrl(state);
  }

  async completeConnect(code: string): Promise<ConnectedAccount> {
    const shortTokenRes = await metaClient.exchangeCodeForShortToken(code);
    const longTokenRes = await metaClient.exchangeShortForLongToken(shortTokenRes.access_token);
    const accessToken = longTokenRes.access_token;
    const profile = await metaClient.getMe(accessToken);

    try {
      await metaClient.subscribeAccountToWebhooks(profile.id, accessToken);
    } catch (subErr) {
      console.warn("Subscribed_apps webhook subscription warning:", subErr);
    }

    return {
      platform: this.id,
      accountId: profile.id,
      username: profile.username,
      name: profile.name,
      profilePictureUrl: profile.profile_picture_url,
      accessToken,
      expiresIn: longTokenRes.expires_in,
    };
  }

  async refreshCredentials(account: AccountCredentials): Promise<RefreshResult> {
    try {
      const res = await metaClient.refreshLongToken(account.decryptedAccessToken);
      return {
        success: true,
        newAccessToken: res.access_token,
        expiresIn: res.expires_in,
      };
    } catch (err: unknown) {
      const isAuthError = err instanceof MetaApiError && err.code === 190;
      return {
        success: false,
        requiresReauth: isAuthError,
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async pollMediaComments(account: AccountCredentials, mediaId: string): Promise<InboundEvent[]> {
    const res = await metaClient.fetchMediaComments(mediaId, account.decryptedAccessToken);
    return res.data.map((item) => ({
      channelId: this.id,
      triggerType: "comment" as const,
      accountId: account.accountId,
      commentId: item.id,
      commenterId: item.from?.id ?? "",
      commenterUsername: item.from?.username ?? "",
      commentText: item.text,
      postId: mediaId,
      parentId: item.parent_id ?? null,
      timestamp: new Date(item.timestamp),
    }));
  }
}

export const instagramAdapter = new InstagramChannelAdapter();
