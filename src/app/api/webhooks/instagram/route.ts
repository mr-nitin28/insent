/**
 * Instagram Webhook Ingest Endpoint.
 * Validates HMAC-SHA256 signature, supports comments, live comments, story replies, and DMs,
 * matches rules in memory, enqueues runs idempotently, and kicks the worker.
 */

import { after } from "next/server";
import { env } from "@/config/env";
import { businessConfig } from "@/config/business.config";
import { instagramAdapter } from "@/channels/instagram/adapter";
import { accountsService } from "@/modules/accounts/accounts.service";
import { automationsService } from "@/modules/automations/automations.service";
import { runsService } from "@/modules/runs/runs.service";
import { chooseRule } from "@/core/rules";
import { workerPipeline } from "@/modules/worker/worker-pipeline";
import { supabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN) {
    return new Response(challenge ?? "", { status: 200 });
  }

  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  let parsedPayload: unknown;

  try {
    parsedPayload = await instagramAdapter.verifyAndParse(req);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("signature")) {
      return new Response(JSON.stringify({ error: "Invalid signature" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: "Malformed payload" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const events = instagramAdapter.normalize(parsedPayload);
  let enqueuedCount = 0;

  try {
    for (const event of events) {
      const account = await accountsService.findByPlatformId("instagram", event.accountId);
      if (!account) continue;

      if (event.commenterId === event.accountId) continue;

      const triggerType = event.triggerType ?? "comment";
      if ((triggerType === "comment" || triggerType === "live_comment") && event.parentId) {
        continue;
      }

      const ageSeconds = (Date.now() - event.timestamp.getTime()) / 1000;
      if (ageSeconds > businessConfig.limits.maxCommentAgeSeconds) {
        continue;
      }

      const rules = await automationsService.getActiveRulesForAccount(account.id);
      const match = chooseRule(event.commentText, event.postId, rules, {
        triggerType,
        mediaTimestamp: event.timestamp,
      });
      if (!match) continue;

      const delayMs = (match.rule.delaySeconds ?? 0) * 1000;
      const runAt = delayMs > 0 ? new Date(Date.now() + delayMs) : undefined;

      const inserted = await runsService.enqueueRun({
        workspaceId: account.workspaceId,
        accountId: account.id,
        ruleId: match.rule.id,
        triggerType,
        commentId: event.commentId,
        commenterId: event.commenterId,
        commenterUsername: event.commenterUsername,
        commentText: event.commentText,
        postId: event.postId,
        runAt,
      });

      if (inserted) {
        enqueuedCount++;

        if (
          match.rule.scopeType === "next_post" &&
          (!match.rule.targetMediaIds || match.rule.targetMediaIds.length === 0)
        ) {
          await supabaseAdmin
            .from("automation_rules")
            .update({
              target_media_ids: [event.postId],
              post_scope: event.postId,
              scope_type: "specific",
              updated_at: new Date().toISOString(),
            })
            .eq("id", match.rule.id);
          automationsService.clearAccountCache(account.id);
        }
      }
    }
  } catch (error: unknown) {
    console.error("Database ingestion error during webhook processing:", error);
    return new Response(JSON.stringify({ error: "Ingestion failure" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    after(async () => {
      try {
        await workerPipeline.drainBatch();
      } catch (workerErr) {
        console.error("Background worker kick encountered error:", workerErr);
      }
    });
  } catch {
    queueMicrotask(() => {
      void workerPipeline.drainBatch().catch(() => {});
    });
  }

  return new Response(JSON.stringify({ success: true, enqueued: enqueuedCount }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}
