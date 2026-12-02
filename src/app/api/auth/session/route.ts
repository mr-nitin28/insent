/**
 * Session status check endpoint.
 */

import { NextResponse } from "next/server";
import { isAuthEnforced, resolveWorkspaceSession } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const session = await resolveWorkspaceSession(req);
    return NextResponse.json({
      authenticated: Boolean(session),
      authRequired: isAuthEnforced(),
      workspaceId: session?.workspaceId ?? null,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
