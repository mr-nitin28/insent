/**
 * Cron maintenance route: drains worker queue, refreshes expiring 60-day tokens, and purges expired PII.
 */

import { businessConfig } from "@/config/business.config";
import { verifyCronSecret } from "@/lib/auth";
import { workerPipeline } from "@/modules/worker/worker-pipeline";
import { retentionService } from "@/modules/retention/retention.service";
import { accountsService } from "@/modules/accounts/accounts.service";
import { instagramAdapter } from "@/channels/instagram/adapter";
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
    const drainResult = await workerPipeline.drainBatch(20);

    let refreshedTokens = 0;
    const expiring = await accountsService.findExpiringAccounts(7);
    for (const acc of expiring) {
      const refresh = await instagramAdapter.refreshCredentials(acc);
      if (refresh.success) {
        await accountsService.updateCredentials(acc.id, refresh.newAccessToken, refresh.expiresIn);
        void auditService.record(acc.workspaceId, "token_refreshed", "cron", { accountId: acc.id });
        refreshedTokens++;
      } else if (refresh.requiresReauth) {
        await accountsService.updateAccountStatus(acc.id, "needs_reauth");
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
