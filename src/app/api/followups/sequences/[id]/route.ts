/**
 * Follow-Up Sequence by ID management (Pause/Activate/Delete).
 */

import { NextResponse } from "next/server";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { followupsService } from "@/modules/followups/followups.service";

export const runtime = "nodejs";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const { id } = await params;
    const body = (await req.json()) as { status?: string };
    if (body.status !== "active" && body.status !== "paused") {
      return NextResponse.json({ error: "Status must be 'active' or 'paused'" }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from("followup_sequences")
      .update({ status: body.status, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("workspace_id", session.workspaceId)
      .select("*")
      .maybeSingle();

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    if (!data) return NextResponse.json({ error: "Sequence not found" }, { status: 404 });
    return NextResponse.json({ success: true, sequence: data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const { id } = await params;
    const deleted = await followupsService.deleteSequence(session.workspaceId, id);
    if (!deleted) return NextResponse.json({ error: "Sequence not found" }, { status: 404 });
    return NextResponse.json({ success: true, deleted: id });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
