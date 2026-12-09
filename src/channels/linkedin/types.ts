/**
 * LinkedIn Community Management API & Webhook TypeScript definitions.
 */

export type LinkedInMessagingMode =
  "comment_reply_only" | "hitl_dm_copilot" | "official_partner_api";

export interface LinkedInTokenResponse {
  readonly access_token: string;
  readonly expires_in: number;
  readonly refresh_token?: string;
  readonly refresh_token_expires_in?: number;
  readonly scope?: string;
}

export interface LinkedInUserInfo {
  readonly sub: string; // Member ID
  readonly name?: string;
  readonly given_name?: string;
  readonly family_name?: string;
  readonly picture?: string;
  readonly vanityName?: string;
}

export interface LinkedInOrganization {
  readonly id: string;
  readonly urn: string; // urn:li:organization:{id}
  readonly localizedName: string;
  readonly vanityName?: string;
  readonly logoUrl?: string;
}

export interface LinkedInPostElement {
  readonly id: string; // urn:li:share:... or urn:li:ugcPost:...
  readonly commentary?: string;
  readonly createdAt?: number;
  readonly lastModifiedAt?: number;
  readonly visibility?: string;
  readonly lifecycleState?: string;
}

export interface LinkedInCommentObject {
  readonly entity?: string;
  readonly id?: string;
  readonly actor?: string;
  readonly owner?: string;
  readonly object?: string;
  readonly parentComment?: string;
  readonly message?: {
    readonly text?: string;
  };
  readonly created?: {
    readonly time?: number;
    readonly actor?: string;
  };
}

export interface LinkedInSocialNotification {
  readonly notificationId: number | string;
  readonly organizationalEntity: string; // urn:li:organization:{id}
  readonly action:
    | "LIKE"
    | "COMMENT"
    | "SHARE"
    | "SHARE_MENTION"
    | "ADMIN_COMMENT"
    | "COMMENT_EDIT"
    | "COMMENT_DELETE"
    | string;
  readonly sourcePost?: string;
  readonly generatedActivity?: string;
  readonly decoratedGeneratedActivity?: {
    readonly comment?: LinkedInCommentObject;
  };
  readonly lastModifiedAt?: number;
  readonly subscriber?: string;
}

export interface LinkedInWebhookPayload {
  readonly type: string;
  readonly notifications?: readonly LinkedInSocialNotification[];
}
