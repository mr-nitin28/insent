/**
 * Cron maintenance route: drains worker queue, refreshes expiring 60-day tokens, and purges expired PII.
 */

import { businessConfig } from "@/config/business.config";
import { verifyCronSecret } from "@/lib/auth";
import { workerPipeline } from "@/modules/worker/worker-pipeline";
import { followupRunner } from "@/modules/followups/followup-runner";
import { retentionService } from "@/modules/retention/retention.service";
import { accountsService } from "@/modules/accounts/accounts.service";
import { channelRegistry } from "@/channels/registry";
import { auditService } from "@/modules/audit/audit.service";

export const runtime = "nodejs";

export async function GET(req: Request) {
  if (!verifyCronSecret(req)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const [drainResult, followupResult] = await Promise.all([
      workerPipeline.drainBatch(20),
      followupRunner.drainDueFollowups(20),
    ]);

    let refreshedTokens = 0;
    const expiring = await accountsService.findExpiringAccounts(7);
    for (const acc of expiring) {
      try {
        const adapter = channelRegistry.get(acc.platform);
        const refresh = await adapter.refreshCredentials(acc);
        if (refresh.success) {
          await accountsService.updateCredentials(
            acc.id,
            refresh.newAccessToken,
            refresh.expiresIn,
            {
              newRefreshToken: refresh.newRefreshToken,
              refreshExpiresIn: refresh.refreshExpiresIn,
            },
          );
          void auditService.record(acc.workspaceId, "token_refreshed", "cron", {
            accountId: acc.id,
            platform: acc.platform,
          });
          refreshedTokens++;
        } else if (refresh.requiresReauth) {
          await accountsService.updateAccountStatus(acc.id, "needs_reauth");
        }
      } catch (refreshErr) {
        console.error(`Cron token refresh error for account ${acc.id}:`, refreshErr);
      }
    }

    let purgedCount = 0;
    if (businessConfig.features.enableDataRetentionCleanup) {
      purgedCount = await retentionService.purgeExpiredCommentData();
    }

    return new Response(
      JSON.stringify({
        success: true,
        queue: drainResult,
        followups: followupResult,
        refreshedTokens,
        purgedExpiredRecords: purgedCount,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
