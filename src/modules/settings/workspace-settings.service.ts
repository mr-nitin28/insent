/**
 * Runtime workspace settings service allowing multi-tenant white-labeling without code changes.
 */

import { supabaseAdmin } from "@/lib/supabase";
import { businessConfig } from "@/config/business.config";
import { env } from "@/config/env";

export interface RuntimeWorkspaceSettings {
  readonly workspaceId: string;
  readonly brandName: string;
  readonly shortlinkBaseUrl: string;
  readonly disclosureText: string;
  readonly defaultHourlyCap: number;
  readonly defaultDailyCapPerRule: number;
  readonly retentionDays: number;
  readonly outboundWebhookUrl: string | null;
  readonly outboundWebhookSecret: string | null;
}

interface WorkspaceSettingsRow {
  workspace_id: string;
  brand_name: string;
  shortlink_base_url: string | null;
  disclosure_text: string;
  default_hourly_cap: number;
  default_daily_cap_per_rule: number;
  retention_days: number;
  outbound_webhook_url: string | null;
  outbound_webhook_secret: string | null;
}

export const workspaceSettingsService = {
  getDefaults(workspaceId: string): RuntimeWorkspaceSettings {
    return {
      workspaceId,
      brandName: businessConfig.brand.name,
      shortlinkBaseUrl: env.SHORTLINK_BASE_URL ?? env.NEXT_PUBLIC_APP_URL,
      disclosureText: businessConfig.templates.disclosureText,
      defaultHourlyCap: businessConfig.limits.hourlyCapPerAccount,
      defaultDailyCapPerRule: businessConfig.limits.dailyCapPerRule,
      retentionDays: businessConfig.limits.retentionDays,
      outboundWebhookUrl: null,
      outboundWebhookSecret: null,
    };
  },

  async getForWorkspace(workspaceId: string): Promise<RuntimeWorkspaceSettings> {
    const defaults = this.getDefaults(workspaceId);
    try {
      const { data, error } = await supabaseAdmin
        .from("workspace_settings")
        .select("*")
        .eq("workspace_id", workspaceId)
        .maybeSingle();

      if (error || !data) return defaults;

      const row = data as WorkspaceSettingsRow;
      return {
        workspaceId,
        brandName: row.brand_name || defaults.brandName,
        shortlinkBaseUrl: row.shortlink_base_url || defaults.shortlinkBaseUrl,
        disclosureText: row.disclosure_text ?? defaults.disclosureText,
        defaultHourlyCap: row.default_hourly_cap || defaults.defaultHourlyCap,
        defaultDailyCapPerRule: row.default_daily_cap_per_rule || defaults.defaultDailyCapPerRule,
        retentionDays: row.retention_days || defaults.retentionDays,
        outboundWebhookUrl: row.outbound_webhook_url,
        outboundWebhookSecret: row.outbound_webhook_secret,
      };
    } catch {
      return defaults;
    }
  },

  async updateForWorkspace(
    workspaceId: string,
    patch: Partial<Omit<RuntimeWorkspaceSettings, "workspaceId">>,
  ): Promise<RuntimeWorkspaceSettings> {
    if (patch.shortlinkBaseUrl) {
      const parsed = new URL(patch.shortlinkBaseUrl);
      if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") {
        throw new Error("Shortlink base URL must use HTTPS in production");
      }
    }
    if (patch.outboundWebhookUrl) {
      const parsed = new URL(patch.outboundWebhookUrl);
      if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") {
        throw new Error("Outbound webhook URL must use HTTPS");
      }
    }

    const current = await this.getForWorkspace(workspaceId);
    const payload = {
      workspace_id: workspaceId,
      brand_name: patch.brandName ?? current.brandName,
      shortlink_base_url:
        patch.shortlinkBaseUrl !== undefined ? patch.shortlinkBaseUrl : current.shortlinkBaseUrl,
      disclosure_text: patch.disclosureText ?? current.disclosureText,
      default_hourly_cap: patch.defaultHourlyCap ?? current.defaultHourlyCap,
      default_daily_cap_per_rule: patch.defaultDailyCapPerRule ?? current.defaultDailyCapPerRule,
      retention_days: patch.retentionDays ?? current.retentionDays,
      outbound_webhook_url:
        patch.outboundWebhookUrl !== undefined
          ? patch.outboundWebhookUrl
          : current.outboundWebhookUrl,
      outbound_webhook_secret:
        patch.outboundWebhookSecret !== undefined
          ? patch.outboundWebhookSecret
          : current.outboundWebhookSecret,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabaseAdmin
      .from("workspace_settings")
      .upsert(payload, { onConflict: "workspace_id" });

    if (error) {
      throw new Error(`Failed to update workspace settings: ${error.message}`);
    }

    return this.getForWorkspace(workspaceId);
  },
};
