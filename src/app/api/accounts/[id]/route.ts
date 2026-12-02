/**
 * Account by ID management (Workspace-scoped Delete / Disconnect).
 */

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { auditService } from "@/modules/audit/audit.service";

export const runtime = "nodejs";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const { id } = await params;
    const { data: deleted, error } = await supabaseAdmin
      .from("social_accounts")
      .delete()
      .eq("id", id)
      .eq("workspace_id", session.workspaceId)
      .select("id")
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!deleted) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    void auditService.record(session.workspaceId, "account_disconnected", session.actorId, {
      accountId: id,
    });

    return NextResponse.json({ success: true, deleted: id });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
