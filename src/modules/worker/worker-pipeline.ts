/**
 * Queue Worker Pipeline.
 * Reaps stuck runs, claims batches with SKIP LOCKED, enforces workspace/rule caps,
 * checks follow-gate, creates attributed tracked links, and dispatches DMs.
 */

import { supabaseAdmin } from "@/lib/supabase";
import { businessConfig } from "@/config/business.config";
import { runsService, type AutomationRunRow } from "@/modules/runs/runs.service";
import { accountsService } from "@/modules/accounts/accounts.service";
import { automationsService } from "@/modules/automations/automations.service";
import { linksService } from "@/modules/links/links.service";
import { workspaceSettingsService } from "@/modules/settings/workspace-settings.service";
import { handleChannelSendResult } from "./worker-outcome";
import { channelRegistry } from "@/channels/registry";
import { evaluateThrottle } from "@/core/throttle";
import { renderTemplate } from "@/core/templates";
import type { QuickReplyOption } from "@/core/rules";
import type { InboundEvent } from "@/channels/types";

export interface DrainResult {
  readonly claimed: number;
  readonly sent: number;
  readonly delayed: number;
  readonly skipped: number;
  readonly failed: number;
  readonly unknown: number;
}

interface RuleRow {
  id: string;
  status: string;
  destination_ref: string;
  message_template: string;
  public_reply_template: string | null;
  quick_replies?: QuickReplyOption[];
  follow_gate_enabled?: boolean;
  follow_gate_message?: string | null;
}

export const workerPipeline = {
  async drainBatch(batchSize = 10): Promise<DrainResult> {
    await runsService.reapStuckRuns(300);
    const runs = await runsService.claimBatch(
      batchSize,
      businessConfig.limits.maxCommentAgeSeconds,
    );

    let [sent, delayed, skipped, failed, unknown] = [0, 0, 0, 0, 0];
    const outcomes = await Promise.all(runs.map((run) => this.processRun(run)));
    for (const outcome of outcomes) {
      if (outcome === "sent") sent++;
      else if (outcome === "delayed") delayed++;
      else if (outcome === "skipped") skipped++;
      else if (outcome === "failed") failed++;
      else if (outcome === "unknown") unknown++;
    }
    return { claimed: runs.length, sent, delayed, skipped, failed, unknown };
  },

  async processRun(
    run: AutomationRunRow,
  ): Promise<"sent" | "delayed" | "skipped" | "failed" | "unknown"> {
    const wsSettings = await workspaceSettingsService.getForWorkspace(run.workspace_id);
    const fromStatus = run.status;

    const { data: settings } = await supabaseAdmin
      .from("app_settings")
      .select("kill_switch_active")
      .eq("workspace_id", run.workspace_id)
      .maybeSingle();

    if (settings?.kill_switch_active) {
      await runsService.markRunOutcome(run.id, "skipped", run.attempts, {
        fromStatus,
        reason: "Workspace emergency kill switch is active",
      });
      return "skipped";
    }

    const ageSeconds = (Date.now() - new Date(run.created_at).getTime()) / 1000;
    if (ageSeconds > businessConfig.limits.maxCommentAgeSeconds) {
      await runsService.markRunOutcome(run.id, "skipped", run.attempts, {
        fromStatus,
        reason: "Comment age exceeds Meta 6.5-day private reply window",
      });
      return "skipped";
    }

    const { data: accountRow } = await supabaseAdmin
      .from("social_accounts")
      .select("id, platform, account_id, hourly_cap, status")
      .eq("id", run.account_id)
      .maybeSingle();

    if (!accountRow || accountRow.status !== "connected") {
      await runsService.markRunOutcome(run.id, "failed", run.attempts + 1, {
        fromStatus,
        reason: "Connected social account is unavailable or requires re-authentication",
      });
      return "failed";
    }

    const credentials = await accountsService.findByPlatformId(
      accountRow.platform,
      accountRow.account_id,
    );
    if (!credentials) {
      await runsService.markRunOutcome(run.id, "failed", run.attempts + 1, {
        fromStatus,
        reason: "Failed to retrieve decrypted social account credentials",
      });
      return "failed";
    }

    const hourlySends = await accountsService.countSendsInLastHour(credentials.id);
    const throttle = evaluateThrottle(hourlySends, accountRow.hourly_cap);
    if (throttle.action === "delay") {
      await runsService.markRunOutcome(run.id, "pending", run.attempts, {
        fromStatus,
        reason: throttle.reason,
        nextRunAt: throttle.delayUntil,
      });
      return "delayed";
    }

    const { data: ruleData } = await supabaseAdmin
      .from("automation_rules")
      .select("*")
      .eq("id", run.rule_id ?? "")
      .maybeSingle();

    const rule = ruleData as RuleRow | null;
    if (!rule || rule.status !== "active") {
      await runsService.markRunOutcome(run.id, "skipped", run.attempts, {
        fromStatus,
        reason: "Automation rule is missing or inactive",
      });
      return "skipped";
    }

    const dailyRuleSends = await runsService.countRuleSendsToday(rule.id);
    if (dailyRuleSends >= wsSettings.defaultDailyCapPerRule) {
      await runsService.markRunOutcome(run.id, "skipped", run.attempts, {
        fromStatus,
        reason: `Daily rule cap reached (${dailyRuleSends}/${wsSettings.defaultDailyCapPerRule})`,
      });
      return "skipped";
    }

    const isDirectUrl =
      rule.destination_ref.startsWith("http://") || rule.destination_ref.startsWith("https://");
    const providerId = isDirectUrl ? "custom-url" : "anozik";

    let linkUrl = rule.destination_ref;
    if (businessConfig.features.enableLinkTracking) {
      const { slug } = await linksService.createTrackedLink(
        run.workspace_id,
        rule.id,
        { providerId, value: rule.destination_ref },
        run.id,
      );
      linkUrl = `${wsSettings.shortlinkBaseUrl.replace(/\/+$/, "")}/r/${slug}`;
    } else {
      linkUrl = await automationsService.validateDestination(rule.destination_ref);
    }

    const adapter = channelRegistry.get(credentials.platform);
    const event: InboundEvent = {
      channelId: credentials.platform,
      triggerType: run.trigger_type ?? "comment",
      accountId: credentials.accountId,
      commentId: run.comment_id,
      commenterId: run.commenter_id ?? "",
      commenterUsername: run.commenter_username ?? "",
      commentText: run.comment_text ?? "",
      postId: run.post_id,
      timestamp: new Date(run.created_at),
    };

    let messageToSend = renderTemplate(
      rule.message_template,
      {
        username: run.commenter_username ?? "",
        link: linkUrl,
        post_id: run.post_id,
        account_username: credentials.username,
      },
      wsSettings.disclosureText,
      businessConfig.limits.maxMessageLength,
    );
    let quickReplies = rule.quick_replies;

    if (rule.follow_gate_enabled && adapter.checkUserFollows && event.commenterId) {
      const isFollowing = await adapter.checkUserFollows(credentials, event.commenterId);
      if (isFollowing === false) {
        messageToSend = renderTemplate(
          rule.follow_gate_message ||
            "Hey @{username}! Follow our page first and tap below to unlock your link.",
          { username: run.commenter_username ?? "", account_username: credentials.username },
          wsSettings.disclosureText,
          businessConfig.limits.maxMessageLength,
        );
        quickReplies = [{ title: "I'm Following ✅", payload: `VERIFY_FOLLOW:${rule.id}` }];
      }
    }

    const result = await adapter.send(credentials, event, messageToSend, { quickReplies });

    return handleChannelSendResult({
      run,
      ruleId: rule.id,
      publicReplyTemplate: rule.public_reply_template,
      credentials,
      adapter,
      event,
      linkUrl,
      result,
    });
  },
};
