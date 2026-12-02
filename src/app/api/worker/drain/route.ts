/**
 * Manual Worker Drain Trigger for authenticated Dashboard operators.
 */

import { NextResponse } from "next/server";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { workerPipeline } from "@/modules/worker/worker-pipeline";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) {
    return unauthorizedResponse();
  }

  try {
    const drainResult = await workerPipeline.drainBatch(25);
    return NextResponse.json({ success: true, ...drainResult });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
