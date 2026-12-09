/**
 * LinkedIn Channel Adapter implementing ChannelAdapter interface for Community Management API.
 */

import type {
  AccountCredentials,
  ChannelAdapter,
  ChannelContentResponse,
  ConnectedAccount,
  InboundEvent,
  RefreshResult,
  SendResult,
} from "../types";
import { linkedinClient } from "./client";
import { LinkedInApiError } from "./http";
import { mapLinkedInSendError, normalizeLinkedInPayload } from "./normalizer";
import { linkedInWebhookSchema, type LinkedInWebhookInput } from "./schemas";
import { verifyLinkedInSignature } from "./signature";

export class LinkedInChannelAdapter implements ChannelAdapter {
  public readonly id = "linkedin";
  public readonly supportsSeparatePublicReply = false;

  async verifyAndParse(req: Request): Promise<LinkedInWebhookInput> {
    const rawBody = await req.text();
    const signature = req.headers.get("x-li-signature");

    if (!verifyLinkedInSignature(rawBody, signature)) {
      throw new Error("Invalid LinkedIn webhook signature");
    }

    try {
      return linkedInWebhookSchema.parse(JSON.parse(rawBody));
    } catch {
      throw new Error("Invalid LinkedIn JSON webhook payload");
    }
  }

  normalize(payload: unknown): InboundEvent[] {
    return normalizeLinkedInPayload(this.id, payload);
  }

  async send(account: AccountCredentials, event: InboundEvent, text: string): Promise<SendResult> {
    try {
      const res = await linkedinClient.replyToComment({
        postUrn: event.postId,
        actorUrn: account.accountId,
        text,
        parentCommentUrn: event.commentId,
        accessToken: account.decryptedAccessToken,
      });
      return {
        type: "sent",
        messageId: res.entity ?? res.id ?? `li_comment_${Date.now()}`,
      };
    } catch (err: unknown) {
      return mapLinkedInSendError(err);
    }
  }

  async fetchContent(
    account: AccountCredentials,
    options?: { type?: string; limit?: number; after?: string },
  ): Promise<ChannelContentResponse> {
    const limit = Math.min(options?.limit ?? 24, 50);
    const start = options?.after ? Number(options.after) || 0 : 0;
    const res = await linkedinClient.fetchOrganizationPosts(
      account.accountId,
      account.decryptedAccessToken,
      limit,
      start,
    );

    const media = (res.elements ?? []).map((post) => ({
      id: post.id,
      caption: post.commentary || post.id,
      permalink: `https://www.linkedin.com/feed/update/${encodeURIComponent(post.id)}/`,
      mediaProductType: "POST" as const,
      timestamp: post.createdAt ? new Date(post.createdAt).toISOString() : undefined,
    }));

    return {
      media,
      paging:
        media.length >= limit ? { cursors: { after: String(start + media.length) } } : undefined,
    };
  }

  connectUrl(state: string): string {
    return linkedinClient.buildAuthorizeUrl(state);
  }

  async completeConnect(code: string): Promise<ConnectedAccount> {
    const tokens = await linkedinClient.exchangeCodeForTokens(code);
    const [userInfo, orgs] = await Promise.all([
      linkedinClient.fetchUserInfo(tokens.access_token),
      linkedinClient.fetchAdminOrganizations(tokens.access_token).catch(() => []),
    ]);

    const personUrn = `urn:li:person:${userInfo.sub}`;
    const primaryOrg = orgs[0];

    if (primaryOrg) {
      try {
        await linkedinClient.subscribeOrgNotifications(
          primaryOrg.urn,
          personUrn,
          tokens.access_token,
        );
      } catch (subErr) {
        console.warn("LinkedIn eventSubscriptions warning:", subErr);
      }
      return {
        platform: this.id,
        accountId: primaryOrg.urn,
        username: primaryOrg.vanityName || primaryOrg.id,
        name: primaryOrg.localizedName,
        profilePictureUrl: primaryOrg.logoUrl,
        accessToken: tokens.access_token,
        expiresIn: tokens.expires_in,
        refreshToken: tokens.refresh_token,
        refreshExpiresIn: tokens.refresh_token_expires_in,
        accountType: "organization",
        accountMetadata: {
          organizationUrn: primaryOrg.urn,
          adminMemberUrn: personUrn,
          adminName: userInfo.name,
          messagingMode: "hitl_dm_copilot",
          availableOrganizations: orgs,
        },
      };
    }

    return {
      platform: this.id,
      accountId: personUrn,
      username: userInfo.vanityName || userInfo.sub,
      name: userInfo.name,
      profilePictureUrl: userInfo.picture,
      accessToken: tokens.access_token,
      expiresIn: tokens.expires_in,
      refreshToken: tokens.refresh_token,
      refreshExpiresIn: tokens.refresh_token_expires_in,
      accountType: "member",
      accountMetadata: {
        personUrn,
        messagingMode: "hitl_dm_copilot",
      },
    };
  }

  async refreshCredentials(account: AccountCredentials): Promise<RefreshResult> {
    if (!account.decryptedRefreshToken) {
      return {
        success: false,
        requiresReauth: true,
        reason: "No LinkedIn refresh token stored; manual re-authorization required",
      };
    }

    try {
      const res = await linkedinClient.refreshAccessToken(account.decryptedRefreshToken);
      return {
        success: true,
        newAccessToken: res.access_token,
        expiresIn: res.expires_in,
        newRefreshToken: res.refresh_token,
        refreshExpiresIn: res.refresh_token_expires_in,
      };
    } catch (err: unknown) {
      const requiresReauth =
        err instanceof LinkedInApiError && (err.status === 400 || err.status === 401);
      return {
        success: false,
        requiresReauth,
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

export const linkedinAdapter = new LinkedInChannelAdapter();
