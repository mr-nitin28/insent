/**
 * Dedicated typed HTTP client for Meta Graph API calls.
 */

import { env } from "@/config/env";
import { getGraphUrl, handleMetaResponse } from "./meta-http";
import {
  MetaApiError,
  type MetaProfileResponse,
  type MetaSendResponse,
  type MetaTokenResponse,
  type MetaCommentItem,
  type MetaMediaItem,
  type MetaMediaResponse,
} from "./types";
import type { QuickReplyOption } from "@/core/rules";

export {
  MetaApiError,
  type MetaProfileResponse,
  type MetaSendResponse,
  type MetaTokenResponse,
  type MetaCommentItem,
  type MetaMediaItem,
  type MetaMediaResponse,
};

export const metaClient = {
  buildAuthorizeUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: env.INSTAGRAM_APP_ID,
      redirect_uri: `${env.NEXT_PUBLIC_APP_URL}/api/oauth/callback`,
      response_type: "code",
      scope:
        "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_messages",
      state,
    });
    return `https://www.instagram.com/oauth/authorize?${params.toString()}`;
  },

  async exchangeCodeForShortToken(code: string): Promise<MetaTokenResponse> {
    const form = new URLSearchParams({
      client_id: env.INSTAGRAM_APP_ID,
      client_secret: env.INSTAGRAM_APP_SECRET,
      grant_type: "authorization_code",
      redirect_uri: `${env.NEXT_PUBLIC_APP_URL}/api/oauth/callback`,
      code,
    });
    const res = await fetch("https://api.instagram.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    return handleMetaResponse<MetaTokenResponse>(res, "exchangeCodeForShortToken");
  },

  async exchangeShortForLongToken(shortToken: string): Promise<MetaTokenResponse> {
    const params = new URLSearchParams({
      grant_type: "ig_exchange_token",
      client_secret: env.INSTAGRAM_APP_SECRET,
      access_token: shortToken,
    });
    const res = await fetch(`${getGraphUrl("/access_token", shortToken)}?${params.toString()}`);
    return handleMetaResponse<MetaTokenResponse>(res, "exchangeShortForLongToken");
  },

  async refreshLongToken(longToken: string): Promise<MetaTokenResponse> {
    const params = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: longToken });
    const res = await fetch(
      `${getGraphUrl("/refresh_access_token", longToken)}?${params.toString()}`,
    );
    return handleMetaResponse<MetaTokenResponse>(res, "refreshLongToken");
  },

  async getMe(accessToken: string): Promise<MetaProfileResponse> {
    if (accessToken.startsWith("EAA")) {
      try {
        const pagesRes = await fetch(
          `${getGraphUrl("/me/accounts", accessToken)}?fields=id,name,instagram_business_account{id,username,name,profile_picture_url}&access_token=${accessToken}`,
        );
        const pagesJson = (await pagesRes.json()) as {
          data?: Array<{ instagram_business_account?: MetaProfileResponse }>;
        };
        const found = pagesJson.data?.find((p) => p.instagram_business_account?.id);
        if (found?.instagram_business_account) return found.instagram_business_account;
      } catch {}
    }
    const params = new URLSearchParams({
      fields: "id,username,name,profile_picture_url",
      access_token: accessToken,
    });
    const res = await fetch(`${getGraphUrl("/me", accessToken)}?${params.toString()}`);
    return handleMetaResponse<MetaProfileResponse>(res, "getMe");
  },

  async subscribeAccountToWebhooks(igUserId: string, token: string): Promise<{ success: boolean }> {
    const form = new URLSearchParams({
      subscribed_fields: "comments,messages",
      access_token: token,
    });
    const res = await fetch(getGraphUrl(`/${igUserId}/subscribed_apps`, token), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    return handleMetaResponse<{ success: boolean }>(res, "subscribeAccountToWebhooks");
  },

  async sendMessage(
    igUserId: string,
    recipient: { comment_id: string } | { id: string },
    text: string,
    accessToken: string,
    quickReplies?: readonly QuickReplyOption[],
  ): Promise<MetaSendResponse> {
    const messagePayload: Record<string, unknown> = { text };
    if (quickReplies && quickReplies.length > 0) {
      messagePayload.quick_replies = quickReplies.slice(0, 13).map((qr) => ({
        content_type: "text",
        title: qr.title.slice(0, 20),
        payload: qr.payload.slice(0, 1000),
      }));
    }
    const res = await fetch(getGraphUrl(`/${igUserId}/messages`, accessToken), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ recipient, message: messagePayload }),
    });
    return handleMetaResponse<MetaSendResponse>(res, "sendMessage");
  },

  async sendPrivateReply(
    igUserId: string,
    commentId: string,
    text: string,
    accessToken: string,
    quickReplies?: readonly QuickReplyOption[],
  ): Promise<MetaSendResponse> {
    return this.sendMessage(igUserId, { comment_id: commentId }, text, accessToken, quickReplies);
  },

  async replyToCommentPublicly(
    commentId: string,
    message: string,
    accessToken: string,
  ): Promise<{ id: string }> {
    const form = new URLSearchParams({ message, access_token: accessToken });
    const res = await fetch(getGraphUrl(`/${commentId}/replies`, accessToken), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    return handleMetaResponse<{ id: string }>(res, "replyToCommentPublicly");
  },

  async checkUserFollowsBusiness(
    scopedUserId: string,
    accessToken: string,
  ): Promise<boolean | null> {
    try {
      const params = new URLSearchParams({
        fields: "is_user_follow_business",
        access_token: accessToken,
      });
      const res = await fetch(
        `${getGraphUrl(`/${scopedUserId}`, accessToken)}?${params.toString()}`,
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { is_user_follow_business?: boolean };
      return typeof data.is_user_follow_business === "boolean"
        ? data.is_user_follow_business
        : null;
    } catch {
      return null;
    }
  },

  async fetchMediaComments(mediaId: string, token: string): Promise<{ data: MetaCommentItem[] }> {
    const params = new URLSearchParams({
      fields: "id,text,timestamp,from,parent_id",
      access_token: token,
    });
    const res = await fetch(`${getGraphUrl(`/${mediaId}/comments`, token)}?${params.toString()}`);
    return handleMetaResponse<{ data: MetaCommentItem[] }>(res, "fetchMediaComments");
  },

  async fetchUserMedia(
    igUserId: string,
    token: string,
    limit = 24,
    after?: string,
  ): Promise<MetaMediaResponse> {
    const params = new URLSearchParams({
      fields:
        "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count",
      access_token: token,
      limit: String(limit),
    });
    if (after) params.set("after", after);
    const res = await fetch(`${getGraphUrl(`/${igUserId}/media`, token)}?${params.toString()}`);
    return handleMetaResponse<MetaMediaResponse>(res, "fetchUserMedia");
  },

  async fetchUserStories(igUserId: string, token: string): Promise<MetaMediaResponse> {
    const params = new URLSearchParams({
      fields: "id,caption,media_type,media_url,permalink,timestamp",
      access_token: token,
    });
    const res = await fetch(`${getGraphUrl(`/${igUserId}/stories`, token)}?${params.toString()}`);
    return handleMetaResponse<MetaMediaResponse>(res, "fetchUserStories");
  },
};
