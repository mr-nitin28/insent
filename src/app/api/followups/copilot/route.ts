/**
 * 1-Click LinkedIn DM Copilot Queue API: Lists follow-up drafts awaiting human dispatch.
 */

import { NextResponse } from "next/server";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { copilotService } from "@/modules/followups/copilot.service";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const tasks = await copilotService.listCopilotQueue(session.workspaceId);
    return NextResponse.json({ tasks });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
