/**
 * Dashboard UI TypeScript contracts.
 */

export type ScopeType = "specific" | "all" | "next_post" | "story";
export type TriggerType = "comment" | "story_reply" | "dm" | "live_comment" | "comment_reply";

export interface QuickReplyOption {
  title: string;
  payload: string;
}

export interface DashboardStats {
  pending: number;
  sending: number;
  sentToday: number;
  failed: number;
  unknownDelivery: number;
  total: number;
  conversionsCount?: number;
  conversionsRevenue?: number;
}

export interface DashboardAccount {
  id: string;
  platform: string;
  account_id: string;
  username: string;
  name: string | null;
  profile_picture_url: string | null;
  status: "connected" | "needs_reauth" | "restricted" | "disconnected";
  hourly_cap: number;
  daily_cap?: number;
  account_type?: string;
  created_at: string;
}

export interface MediaSnapshotItem {
  id: string;
  caption?: string;
  permalink?: string;
  mediaUrl?: string;
  thumbnailUrl?: string;
  mediaProductType?: "FEED" | "REELS" | "STORY" | "POST";
  timestamp?: string;
}

export interface DashboardRule {
  id: string;
  account_id?: string;
  name: string;
  priority: number;
  match_mode: "exact" | "whole_word" | "contains";
  keywords: string[];
  exclude_keywords?: string[];
  catch_all?: boolean;
  trigger_type?: TriggerType;
  scope_type?: ScopeType;
  target_media_ids?: string[];
  target_media_snapshot?: MediaSnapshotItem[];
  post_scope: string | null;
  destination_ref: string;
  message_template: string;
  public_reply_template: string | null;
  quick_replies?: QuickReplyOption[];
  follow_gate_enabled?: boolean;
  follow_gate_message?: string | null;
  delay_seconds?: number;
  followup_sequence_id?: string | null;
  status: "active" | "paused";
  created_at: string;
}

export interface DashboardRun {
  id: string;
  rule_id: string | null;
  comment_id: string;
  commenter_username: string | null;
  comment_text: string | null;
  status: "pending" | "sending" | "sent" | "skipped" | "failed" | "unknown_delivery";
  reason: string | null;
  attempts: number;
  created_at: string;
  sent_at: string | null;
}

export interface FollowupStepData {
  id: string;
  step_order: number;
  action_mode: "comment_reply" | "hitl_dm_copilot" | "outbound_webhook" | "partner_dm_api";
  delay_minutes: number;
  condition_type: "always" | "if_no_click" | "if_clicked" | "if_no_reply";
  message_template: string;
  destination_ref: string | null;
}

export interface FollowupSequenceData {
  id: string;
  account_id: string;
  name: string;
  stop_on_link_click: boolean;
  stop_on_reply: boolean;
  stop_on_conversion: boolean;
  status: "active" | "paused";
  followup_steps?: FollowupStepData[];
  created_at: string;
}

export interface FollowupCopilotTask {
  id: string;
  sequence_id: string;
  account_id: string;
  prospect_urn: string | null;
  prospect_handle: string | null;
  post_urn: string;
  root_comment_urn: string;
  current_step_order: number;
  rendered_draft: string | null;
  updated_at: string;
  followup_sequences?: { name: string } | null;
}

export interface WorkspaceSettingsData {
  workspaceId: string;
  brandName: string;
  shortlinkBaseUrl: string;
  disclosureText: string;
  defaultHourlyCap: number;
  defaultDailyCapPerRule: number;
  retentionDays: number;
  outboundWebhookUrl: string | null;
  outboundWebhookSecret: string | null;
}

export interface DashboardData {
  stats: DashboardStats;
  killSwitchActive: boolean;
  workspaceSettings?: WorkspaceSettingsData;
  accounts: DashboardAccount[];
  rules: DashboardRule[];
  recentRuns: DashboardRun[];
  links: Array<{ id: string; slug: string; destination_url: string; click_count: number }>;
  followupSequences?: FollowupSequenceData[];
  copilotTasks?: FollowupCopilotTask[];
}
