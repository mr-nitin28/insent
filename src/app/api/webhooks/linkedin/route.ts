/**
 * LinkedIn Webhook Ingest Endpoint (Community Management API).
 * - GET: Challenge-response verification within 3s using LINKEDIN_CLIENT_SECRET.
 * - POST: Verifies X-LI-Signature, normalizes comment/reply notifications,
 *         enqueues idempotently, cancels follow-ups on prospect reply, and kicks worker via after().
 */

import { after } from "next/server";
import { linkedinAdapter } from "@/channels/linkedin/adapter";
import { computeLinkedInChallengeResponse } from "@/channels/linkedin/signature";
import { accountsService } from "@/modules/accounts/accounts.service";
import { automationsService } from "@/modules/automations/automations.service";
import { runsService } from "@/modules/runs/runs.service";
import { followupsService } from "@/modules/followups/followups.service";
import { workerPipeline } from "@/modules/worker/worker-pipeline";
import { chooseRule } from "@/core/rules";
import { getChannelCapabilities } from "@/core/channel-capabilities";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const challengeCode = searchParams.get("challengeCode");

  if (!challengeCode) {
    return new Response(JSON.stringify({ error: "Missing challengeCode" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const challengeResponse = computeLinkedInChallengeResponse(challengeCode);
    return new Response(JSON.stringify({ challengeCode, challengeResponse }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}

export async function POST(req: Request) {
  let parsedPayload: unknown;

  try {
    parsedPayload = await linkedinAdapter.verifyAndParse(req);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("signature")) {
      return new Response(JSON.stringify({ error: "Invalid LinkedIn signature" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: "Malformed payload" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const events = linkedinAdapter.normalize(parsedPayload);
  const caps = getChannelCapabilities("linkedin");
  let enqueuedCount = 0;

  try {
    for (const event of events) {
      const account = await accountsService.findByPlatformId("linkedin", event.accountId);
      if (!account) continue;

      // Loop guard: drop comments from org itself or connected admin person
      const adminUrn = account.accountMetadata?.adminMemberUrn;
      if (event.commenterId === event.accountId || (adminUrn && event.commenterId === adminUrn)) {
        continue;
      }

      if (event.parentId) {
        void followupsService.handleProspectReplied(account.id, event.parentId);
      }

      const triggerType = event.triggerType ?? "comment";
      const rules = await automationsService.getActiveRulesForAccount(account.id);
      const match = chooseRule(event.commentText, event.postId, rules, {
        triggerType,
        mediaTimestamp: event.timestamp,
      });
      if (!match) continue;

      const delayMs = (match.rule.delaySeconds ?? 0) * 1000;
      const runAt = delayMs > 0 ? new Date(Date.now() + delayMs) : undefined;
      const piiExpiresAt = new Date(Date.now() + caps.piiRetentionHours * 3600 * 1000);

      const inserted = await runsService.enqueueRun({
        workspaceId: account.workspaceId,
        accountId: account.id,
        ruleId: match.rule.id,
        triggerType,
        channelPlatform: "linkedin",
        commentId: event.commentId,
        parentCommentId: event.parentId ?? null,
        actorUrn: event.commenterId,
        commenterId: event.commenterId,
        commenterUsername: event.commenterUsername,
        commentText: event.commentText,
        postId: event.postId,
        runAt,
        piiExpiresAt,
      });

      if (inserted) enqueuedCount++;
    }
  } catch (error: unknown) {
    console.error("Database ingestion error during LinkedIn webhook:", error);
    return new Response(JSON.stringify({ error: "Ingestion failure" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (enqueuedCount > 0) {
    try {
      after(async () => {
        try {
          await workerPipeline.drainBatch(10);
        } catch (workerErr) {
          console.error("LinkedIn background worker kick encountered error:", workerErr);
        }
      });
    } catch {
      queueMicrotask(() => {
        void workerPipeline.drainBatch(10).catch(() => {});
      });
    }
  }

  return new Response(JSON.stringify({ success: true, enqueued: enqueuedCount }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}
