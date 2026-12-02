/**
 * Instagram OAuth Connect Initiation Endpoint with CSRF state cookie binding.
 */

import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { env } from "@/config/env";
import { instagramAdapter } from "@/channels/instagram/adapter";
import {
  OAUTH_STATE_COOKIE_NAME,
  resolveWorkspaceSession,
  signPayload,
  unauthorizedResponse,
} from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) {
    return unauthorizedResponse();
  }

  const nonce = randomBytes(16).toString("hex");
  const authUrl = instagramAdapter.connectUrl(nonce);
  const signedCookie = signPayload({
    nonce,
    workspaceId: session.workspaceId,
    exp: Date.now() + 10 * 60 * 1000,
  });

  const response = NextResponse.redirect(authUrl);
  response.cookies.set(OAUTH_STATE_COOKIE_NAME, signedCookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });

  return response;
}
