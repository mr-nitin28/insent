/**
 * Unified channel adapter interface for multi-platform adaptability.
 */

import type { QuickReplyOption, TriggerType } from "@/core/rules";

export interface InboundEvent {
  readonly channelId: string;
  readonly triggerType?: TriggerType;
  readonly accountId: string; // The social account platform ID (e.g. Meta IG ID)
  readonly commentId: string; // Comment ID or message MID for idempotency
  readonly commenterId: string;
  readonly commenterUsername: string;
  readonly commentText: string;
  readonly postId: string; // Media ID, Story ID, or 'dm_thread'
  readonly parentId?: string | null;
  readonly quickReplyPayload?: string | null;
  readonly timestamp: Date;
  readonly rawEvent?: unknown;
}

export interface AccountCredentials {
  readonly id: string;
  readonly workspaceId: string;
  readonly platform: string;
  readonly accountId: string;
  readonly username: string;
  readonly decryptedAccessToken: string;
  readonly decryptedRefreshToken?: string | null;
  readonly accountType?: string;
  readonly accountMetadata?: Record<string, unknown>;
}

export interface ChannelContentItem {
  readonly id: string;
  readonly caption?: string;
  readonly permalink?: string;
  readonly mediaUrl?: string;
  readonly thumbnailUrl?: string;
  readonly mediaProductType?: "FEED" | "REELS" | "STORY" | "POST";
  readonly timestamp?: string;
}

export interface ChannelContentResponse {
  readonly media: ChannelContentItem[];
  readonly paging?: {
    readonly cursors?: { readonly before?: string; readonly after?: string };
    readonly next?: string;
    readonly previous?: string;
  };
}

export interface SendMessageOptions {
  readonly quickReplies?: readonly QuickReplyOption[];
}

export type SendResult =
  | { readonly type: "sent"; readonly messageId: string }
  | { readonly type: "retry"; readonly delaySeconds: number; readonly reason: string }
  | {
      readonly type: "failed";
      readonly reason: string;
      readonly permanent: boolean;
      readonly requiresReauth?: boolean;
      readonly isDuplicate?: boolean;
      readonly isRestricted?: boolean;
    }
  | { readonly type: "unknown"; readonly reason: string };

export interface ConnectedAccount {
  readonly platform: string;
  readonly accountId: string;
  readonly username: string;
  readonly name?: string;
  readonly profilePictureUrl?: string;
  readonly accessToken: string;
  readonly expiresIn?: number;
  readonly refreshToken?: string;
  readonly refreshExpiresIn?: number;
  readonly accountType?: string;
  readonly accountMetadata?: Record<string, unknown>;
}

export type RefreshResult =
  | {
      readonly success: true;
      readonly newAccessToken: string;
      readonly expiresIn?: number;
      readonly newRefreshToken?: string;
      readonly refreshExpiresIn?: number;
    }
  | { readonly success: false; readonly reason: string; readonly requiresReauth: boolean };

export interface ChannelAdapter {
  readonly id: string;
  readonly supportsSeparatePublicReply?: boolean;
  verifyAndParse(req: Request): Promise<unknown>;
  normalize(payload: unknown): InboundEvent[];
  send(
    account: AccountCredentials,
    event: InboundEvent,
    text: string,
    options?: SendMessageOptions,
  ): Promise<SendResult>;
  replyPublicly?(
    account: AccountCredentials,
    event: InboundEvent,
    text: string,
  ): Promise<SendResult>;
  checkUserFollows?(account: AccountCredentials, userId: string): Promise<boolean | null>;
  fetchContent?(
    account: AccountCredentials,
    options?: { type?: string; limit?: number; after?: string },
  ): Promise<ChannelContentResponse>;
  connectUrl(state: string): string;
  completeConnect(code: string): Promise<ConnectedAccount>;
  refreshCredentials(account: AccountCredentials): Promise<RefreshResult>;
}
