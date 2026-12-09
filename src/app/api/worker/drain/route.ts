/**
 * Manual Worker Drain Trigger for authenticated Dashboard operators.
 */

import { NextResponse } from "next/server";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { workerPipeline } from "@/modules/worker/worker-pipeline";
import { followupRunner } from "@/modules/followups/followup-runner";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) {
    return unauthorizedResponse();
  }

  try {
    const [drainResult, followupResult] = await Promise.all([
      workerPipeline.drainBatch(25),
      followupRunner.drainDueFollowups(20),
    ]);
    return NextResponse.json({ success: true, ...drainResult, followups: followupResult });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
