/**
 * Emergency Kill Switch API Route.
 */

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { auditService } from "@/modules/audit/audit.service";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const { data } = await supabaseAdmin
      .from("app_settings")
      .select("kill_switch_active")
      .eq("workspace_id", session.workspaceId)
      .maybeSingle();

    return NextResponse.json({ active: data?.kill_switch_active ?? false });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const body = (await req.json()) as { active?: boolean };
    const nextActive = Boolean(body.active);

    const { data, error } = await supabaseAdmin
      .from("app_settings")
      .upsert(
        {
          workspace_id: session.workspaceId,
          kill_switch_active: nextActive,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id" },
      )
      .select("kill_switch_active")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    void auditService.record(session.workspaceId, "kill_switch_toggled", session.actorId, {
      active: nextActive,
    });

    return NextResponse.json({ success: true, active: data.kill_switch_active });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
