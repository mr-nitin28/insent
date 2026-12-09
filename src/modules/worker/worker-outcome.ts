/**
 * Worker outcome handling helpers extracted to keep worker-pipeline concise and modular.
 */

import { businessConfig } from "@/config/business.config";
import { runsService, type AutomationRunRow } from "@/modules/runs/runs.service";
import { accountsService } from "@/modules/accounts/accounts.service";
import { automationsService } from "@/modules/automations/automations.service";
import { auditService } from "@/modules/audit/audit.service";
import { outboundWebhookService } from "@/modules/webhooks/outbound-webhook.service";
import { followupsService } from "@/modules/followups/followups.service";
import { renderTemplate } from "@/core/templates";
import { calculateRetryPlan } from "@/core/status-machine";
import type {
  AccountCredentials,
  ChannelAdapter,
  InboundEvent,
  SendResult,
} from "@/channels/types";

export async function handleChannelSendResult(params: {
  run: AutomationRunRow;
  ruleId: string;
  publicReplyTemplate: string | null;
  followupSequenceId?: string | null;
  trackedLinkId?: string | null;
  credentials: AccountCredentials;
  adapter: ChannelAdapter;
  event: InboundEvent;
  linkUrl: string;
  result: SendResult;
}): Promise<"sent" | "delayed" | "skipped" | "failed" | "unknown"> {
  const {
    run,
    ruleId,
    publicReplyTemplate,
    followupSequenceId,
    trackedLinkId,
    credentials,
    adapter,
    event,
    linkUrl,
    result,
  } = params;
  const fromStatus = run.status;

  if (result.type === "sent") {
    await runsService.markRunOutcome(run.id, "sent", run.attempts + 1, {
      fromStatus,
      messageId: result.messageId,
    });
    void accountsService.incrementDailyCounter(run.workspace_id, credentials.id, 1, 1, 0);
    void outboundWebhookService.emit(run.workspace_id, "dm.sent", {
      runId: run.id,
      ruleId,
      commentId: run.comment_id,
      commenterUsername: run.commenter_username,
      linkUrl,
    });

    if (
      businessConfig.features.enablePublicReplies &&
      adapter.supportsSeparatePublicReply !== false &&
      adapter.replyPublicly
    ) {
      const rawReply = publicReplyTemplate || businessConfig.templates.defaultPublicReply;
      const replyText = renderTemplate(rawReply, {
        username: run.commenter_username ?? "",
        link: linkUrl,
        post_id: run.post_id,
        account_username: credentials.username,
      });
      adapter.replyPublicly(credentials, event, replyText).catch(() => {});
    }

    if (followupSequenceId) {
      void followupsService.enrollFromRun({
        workspaceId: run.workspace_id,
        sequenceId: followupSequenceId,
        accountId: credentials.id,
        platform: credentials.platform,
        sourceRunId: run.id,
        trackedLinkId: trackedLinkId ?? null,
        prospectUrn: run.actor_urn ?? run.commenter_id,
        prospectHandle: run.commenter_username,
        postUrn: run.post_id,
        rootCommentUrn: run.comment_id,
      });
    }
    return "sent";
  }

  if (result.type === "retry") {
    const plan = calculateRetryPlan(run.attempts + 1, businessConfig.limits.maxSendAttempts);
    if (plan.shouldRetry && plan.delaySeconds) {
      await runsService.markRunOutcome(run.id, "pending", run.attempts + 1, {
        fromStatus,
        reason: result.reason,
        nextRunAt: new Date(Date.now() + plan.delaySeconds * 1000),
      });
      return "delayed";
    }
    await runsService.markRunOutcome(run.id, "failed", run.attempts + 1, {
      fromStatus,
      reason: `Exhausted retries: ${result.reason}`,
    });
    void accountsService.incrementDailyCounter(run.workspace_id, credentials.id, 1, 0, 1);
    return "failed";
  }

  if (result.type === "failed") {
    if (result.isDuplicate) {
      await runsService.markRunOutcome(run.id, "skipped", run.attempts + 1, {
        fromStatus,
        reason: result.reason,
      });
      return "skipped";
    }
    if (result.isRestricted) {
      await accountsService.updateAccountStatus(credentials.id, "restricted");
      await automationsService.pauseRulesForAccount(credentials.id);
      void auditService.record(run.workspace_id, "account_restricted", "worker", {
        accountId: credentials.id,
        reason: result.reason,
      });
      void outboundWebhookService.emit(run.workspace_id, "account.restricted", {
        accountId: credentials.id,
        reason: result.reason,
      });
    } else if (result.requiresReauth) {
      await accountsService.updateAccountStatus(credentials.id, "needs_reauth");
      await automationsService.pauseRulesForAccount(credentials.id);
      void auditService.record(run.workspace_id, "account_needs_reauth", "worker", {
        accountId: credentials.id,
      });
    }
    await runsService.markRunOutcome(run.id, "failed", run.attempts + 1, {
      fromStatus,
      reason: result.reason,
    });
    void accountsService.incrementDailyCounter(run.workspace_id, credentials.id, 1, 0, 1);
    return "failed";
  }

  await runsService.markRunOutcome(run.id, "unknown_delivery", run.attempts + 1, {
    fromStatus,
    reason: result.reason,
  });
  void accountsService.incrementDailyCounter(run.workspace_id, credentials.id, 1, 0, 1);
  return "unknown";
}
