/**
 * Worker Trigger API Route.
 * Protected by INTERNAL_CRON_SECRET or Vercel CRON_SECRET.
 */

import { verifyCronSecret } from "@/lib/auth";
import { workerPipeline } from "@/modules/worker/worker-pipeline";
import { followupRunner } from "@/modules/followups/followup-runner";

export const runtime = "nodejs";

export async function POST(req: Request) {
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
    return new Response(
      JSON.stringify({ success: true, ...drainResult, followups: followupResult }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Worker trigger failed:", message);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
