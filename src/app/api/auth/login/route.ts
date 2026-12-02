/**
 * Operator login endpoint setting signed HttpOnly session cookie.
 */

import { NextResponse } from "next/server";
import { env } from "@/config/env";
import { SESSION_COOKIE_NAME, createSessionToken, verifyOperatorPasscode } from "@/lib/auth";
import { getOrCreateDefaultWorkspace } from "@/lib/workspace";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { passcode?: string };
    const passcode = typeof body.passcode === "string" ? body.passcode.trim() : "";

    if (!passcode || !verifyOperatorPasscode(passcode)) {
      return NextResponse.json({ error: "Invalid passcode" }, { status: 401 });
    }

    const workspaceId = await getOrCreateDefaultWorkspace();
    const token = createSessionToken(workspaceId, "operator");
    const response = NextResponse.json({ success: true, workspaceId });

    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.NODE_ENV === "production",
      path: "/",
      maxAge: 7 * 24 * 3600,
    });

    return response;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
