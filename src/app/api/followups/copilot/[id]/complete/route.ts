/**
 * Copilot Task Completion API: Marks a human-dispatched DM follow-up as sent or skipped.
 */

import { NextResponse } from "next/server";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { copilotService } from "@/modules/followups/copilot.service";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const { id } = await params;
    const body = (await req.json()) as { outcome?: "sent_manually" | "skipped" };
    if (body.outcome !== "sent_manually" && body.outcome !== "skipped") {
      return NextResponse.json(
        { error: "outcome must be 'sent_manually' or 'skipped'" },
        { status: 400 },
      );
    }

    const result = await copilotService.completeCopilotTask(session.workspaceId, id, body.outcome);
    return NextResponse.json({ success: true, ...result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
