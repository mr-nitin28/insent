/**
 * Pure core channel capability definitions for multi-platform rules, throttling, and retention.
 */

export type ChannelPlatform = "instagram" | "linkedin";

export interface ChannelCapabilities {
  readonly platform: ChannelPlatform;
  readonly maxReplyWindowSeconds: number | null;
  readonly maxMessageLength: number;
  readonly piiRetentionHours: number;
  readonly defaultHourlyCap: number;
  readonly defaultDailyCap: number;
  readonly supportsSeparatePublicReply: boolean;
  readonly supportsNestedThreadReply: boolean;
  readonly supportedTriggers: readonly string[];
}

export const CHANNEL_CAPABILITIES: Record<ChannelPlatform, ChannelCapabilities> = {
  instagram: {
    platform: "instagram",
    maxReplyWindowSeconds: 561600, // Meta 6.5-day private reply ceiling
    maxMessageLength: 1000,
    piiRetentionHours: 720, // 30 days
    defaultHourlyCap: 600,
    defaultDailyCap: 5000,
    supportsSeparatePublicReply: true,
    supportsNestedThreadReply: false,
    supportedTriggers: ["comment", "story_reply", "dm", "live_comment"],
  },
  linkedin: {
    platform: "linkedin",
    maxReplyWindowSeconds: null, // Official socialActions/comments has no 7-day cutoff
    maxMessageLength: 1250,
    piiRetentionHours: 24, // LinkedIn Developer Terms 24h member profile cache cap
    defaultHourlyCap: 30,
    defaultDailyCap: 150,
    supportsSeparatePublicReply: false,
    supportsNestedThreadReply: true,
    supportedTriggers: ["comment", "comment_reply"],
  },
};

export function getChannelCapabilities(platform: string): ChannelCapabilities {
  if (platform === "linkedin") {
    return CHANNEL_CAPABILITIES.linkedin;
  }
  return CHANNEL_CAPABILITIES.instagram;
}
