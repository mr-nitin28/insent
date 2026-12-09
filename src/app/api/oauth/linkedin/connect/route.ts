/**
 * LinkedIn OAuth 2.0 Connect Initiation Endpoint with CSRF state cookie binding.
 */

import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { env, isLinkedInConfigured } from "@/config/env";
import { linkedinAdapter } from "@/channels/linkedin/adapter";
import { resolveWorkspaceSession, signPayload, unauthorizedResponse } from "@/lib/auth";

export const runtime = "nodejs";
export const LINKEDIN_OAUTH_COOKIE_NAME = "li_oauth_state";

export async function GET(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) {
    return unauthorizedResponse();
  }

  if (!isLinkedInConfigured()) {
    return NextResponse.json(
      {
        error:
          "LinkedIn OAuth is not configured (LINKEDIN_CLIENT_ID / LINKEDIN_CLIENT_SECRET missing)",
      },
      { status: 503 },
    );
  }

  const nonce = randomBytes(16).toString("hex");
  const authUrl = linkedinAdapter.connectUrl(nonce);
  const signedCookie = signPayload({
    nonce,
    workspaceId: session.workspaceId,
    channel: "linkedin",
    exp: Date.now() + 10 * 60 * 1000,
  });

  const response = NextResponse.redirect(authUrl);
  response.cookies.set(LINKEDIN_OAUTH_COOKIE_NAME, signedCookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });

  return response;
}
