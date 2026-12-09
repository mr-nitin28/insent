/**
 * Links service for tracked link generation, atomic click counting, bot filtering, and conversions.
 */

import { randomBytes, randomUUID, createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase";
import { businessConfig } from "@/config/business.config";
import { destinationRegistry } from "@/destinations/registry";
import type { DestinationRef } from "@/destinations/types";
import { outboundWebhookService } from "@/modules/webhooks/outbound-webhook.service";
import { followupsService } from "@/modules/followups/followups.service";

const BOT_USER_AGENTS = [
  /facebookexternalhit/i,
  /facebot/i,
  /whatsapp/i,
  /twitterbot/i,
  /linkedinbot/i,
  /telegrambot/i,
  /discordbot/i,
  /slackbot/i,
  /pinterest/i,
  /googlebot/i,
  /bingbot/i,
  /applebot/i,
];

export interface TrackedLinkRecord {
  readonly id: string;
  readonly workspace_id: string;
  readonly slug: string;
  readonly destination_url: string;
  readonly click_count: number;
}

export const linksService = {
  isCrawlerBot(userAgent: string | null): boolean {
    if (!userAgent) return false;
    return BOT_USER_AGENTS.some((pattern) => pattern.test(userAgent));
  },

  hashIp(ip: string | null): string | null {
    if (!ip) return null;
    return createHash("sha256").update(ip).digest("hex").slice(0, 16);
  },

  async createTrackedLink(
    workspaceId: string,
    ruleId: string | null,
    destinationRef: DestinationRef,
    runId?: string,
  ): Promise<{ linkId: string; slug: string; targetUrl: string }> {
    const provider = destinationRegistry.get(destinationRef.providerId);
    const { url: targetUrl } = await provider.resolve(destinationRef);
    const slug = randomBytes(4).toString("hex");
    const linkId = randomUUID();

    const baseRow = {
      id: linkId,
      workspace_id: workspaceId,
      rule_id: ruleId,
      slug,
      destination_url: targetUrl,
      click_count: 0,
    };

    const insertPayload: Record<string, unknown> = runId ? { ...baseRow, run_id: runId } : baseRow;
    let { error } = await supabaseAdmin.from("tracked_links").insert(insertPayload);

    if (error && runId && (error.message.includes("run_id") || error.code === "42703")) {
      const fb = await supabaseAdmin.from("tracked_links").insert(baseRow);
      error = fb.error;
    }

    if (error) {
      throw new Error(`Failed to create tracked link: ${error.message}`);
    }

    return { linkId, slug, targetUrl };
  },

  async recordClickAndResolve(
    slug: string,
    userAgent: string | null,
    ip: string | null,
    referrer: string | null,
  ): Promise<{ destinationUrl: string; trackedLinkId: string } | null> {
    const { data: link, error } = await supabaseAdmin
      .from("tracked_links")
      .select("id, workspace_id, slug, destination_url, click_count")
      .eq("slug", slug)
      .maybeSingle();

    if (error || !link) return null;

    const isBot = businessConfig.features.enableBotFiltering ? this.isCrawlerBot(userAgent) : false;
    const ipHash = this.hashIp(ip);

    await supabaseAdmin.from("link_clicks").insert({
      workspace_id: link.workspace_id,
      tracked_link_id: link.id,
      is_bot: isBot,
      user_agent: userAgent?.slice(0, 300) ?? null,
      ip_hash: ipHash,
      referrer: referrer?.slice(0, 300) ?? null,
    });

    if (!isBot) {
      let rpcFailed = false;
      try {
        if (typeof supabaseAdmin.rpc === "function") {
          const rpcRes = await supabaseAdmin.rpc("increment_link_click", { p_link_id: link.id });
          if (rpcRes.error) rpcFailed = true;
        } else {
          rpcFailed = true;
        }
      } catch {
        rpcFailed = true;
      }

      if (rpcFailed) {
        await supabaseAdmin
          .from("tracked_links")
          .update({
            click_count: link.click_count + 1,
            updated_at: new Date().toISOString(),
          })
          .eq("id", link.id);
      }

      void outboundWebhookService.emit(link.workspace_id, "link.clicked", {
        trackedLinkId: link.id,
        slug: link.slug,
        destinationUrl: link.destination_url,
      });
      void followupsService.handleLinkClicked(link.id);
    }

    return { destinationUrl: link.destination_url, trackedLinkId: link.id };
  },

  async recordConversion(input: {
    workspaceId?: string;
    slug?: string;
    trackedLinkId?: string;
    eventName: string;
    value?: number;
    currency?: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ id: string; workspaceId: string }> {
    let resolvedLinkId = input.trackedLinkId ?? null;
    let resolvedWorkspaceId = input.workspaceId ?? null;

    if (input.slug && (!resolvedLinkId || !resolvedWorkspaceId)) {
      const { data: link } = await supabaseAdmin
        .from("tracked_links")
        .select("id, workspace_id")
        .eq("slug", input.slug)
        .maybeSingle();
      if (link) {
        resolvedLinkId = link.id;
        resolvedWorkspaceId = link.workspace_id;
      }
    }

    if (!resolvedWorkspaceId) {
      throw new Error("Unable to resolve workspace for conversion attribution");
    }

    const { data, error } = await supabaseAdmin
      .from("conversions")
      .insert({
        workspace_id: resolvedWorkspaceId,
        tracked_link_id: resolvedLinkId,
        event_name: input.eventName,
        value: input.value ?? null,
        currency: input.currency ?? "USD",
        metadata: input.metadata ?? {},
      })
      .select("id")
      .single();

    if (error || !data) {
      throw new Error(`Failed to record conversion: ${error?.message}`);
    }

    void outboundWebhookService.emit(resolvedWorkspaceId, "conversion.recorded", {
      conversionId: data.id,
      trackedLinkId: resolvedLinkId,
      eventName: input.eventName,
      value: input.value ?? 0,
      currency: input.currency ?? "USD",
    });
    if (resolvedLinkId) {
      void followupsService.handleConversion(resolvedLinkId);
    }

    return { id: data.id, workspaceId: resolvedWorkspaceId };
  },
};
