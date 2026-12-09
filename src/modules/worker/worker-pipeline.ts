/**
 * Queue Worker Pipeline.
 * Reaps stuck runs, claims batches with SKIP LOCKED, enforces workspace/channel/rule caps,
 * delegates dispatch preparation, and handles outcomes.
 */

import { supabaseAdmin } from "@/lib/supabase";
import { businessConfig } from "@/config/business.config";
import { runsService, type AutomationRunRow } from "@/modules/runs/runs.service";
import { accountsService } from "@/modules/accounts/accounts.service";
import { workspaceSettingsService } from "@/modules/settings/workspace-settings.service";
import { handleChannelSendResult } from "./worker-outcome";
import { prepareWorkerDispatch } from "./worker-prep";
import { channelRegistry } from "@/channels/registry";
import { getChannelCapabilities } from "@/core/channel-capabilities";
import { evaluateDailyThrottle, evaluateThrottle } from "@/core/throttle";
import type { QuickReplyOption } from "@/core/rules";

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
  followup_sequence_id?: string | null;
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

    const caps = getChannelCapabilities(run.channel_platform ?? "instagram");
    const ageSeconds = (Date.now() - new Date(run.created_at).getTime()) / 1000;
    if (caps.maxReplyWindowSeconds !== null && ageSeconds > caps.maxReplyWindowSeconds) {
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

    const platformCaps = getChannelCapabilities(accountRow.platform);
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

    if (accountRow.platform === "linkedin") {
      const dailySends = await accountsService.countSendsToday(credentials.id);
      const dailyThrottle = evaluateDailyThrottle(dailySends, platformCaps.defaultDailyCap);
      if (dailyThrottle.action === "delay") {
        await runsService.markRunOutcome(run.id, "pending", run.attempts, {
          fromStatus,
          reason: dailyThrottle.reason,
          nextRunAt: dailyThrottle.delayUntil,
        });
        return "delayed";
      }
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

    const adapter = channelRegistry.get(credentials.platform);
    const prepared = await prepareWorkerDispatch({
      run,
      rule,
      credentials,
      adapter,
      wsSettings,
      maxMessageLength: platformCaps.maxMessageLength,
    });

    const result = await adapter.send(credentials, prepared.event, prepared.messageToSend, {
      quickReplies: prepared.quickReplies,
    });

    return handleChannelSendResult({
      run,
      ruleId: rule.id,
      publicReplyTemplate: rule.public_reply_template,
      followupSequenceId: rule.followup_sequence_id,
      trackedLinkId: prepared.trackedLinkId,
      credentials,
      adapter,
      event: prepared.event,
      linkUrl: prepared.linkUrl,
      result,
    });
  },
};
