/**
 * Instagram OAuth Callback Endpoint.
 * Validates CSRF state cookie, exchanges code for long-lived token,
 * encrypts credentials with AES-256-GCM, and upserts social_accounts.
 */

import { NextResponse } from "next/server";
import { instagramAdapter } from "@/channels/instagram/adapter";
import { encryptToken } from "@/channels/instagram/crypto";
import { supabaseAdmin } from "@/lib/supabase";
import {
  OAUTH_STATE_COOKIE_NAME,
  parseCookieValue,
  safeCompareStrings,
  verifySignedPayload,
} from "@/lib/auth";

export const runtime = "nodejs";

interface OAuthStateCookie {
  readonly nonce: string;
  readonly workspaceId: string;
  readonly exp: number;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const stateParam = searchParams.get("state");
  const error = searchParams.get("error_description") || searchParams.get("error");

  if (error || !code) {
    const errorMsg = encodeURIComponent(error || "Authorization code was missing");
    return NextResponse.redirect(new URL(`/?error=${errorMsg}`, req.url));
  }

  const rawCookie = parseCookieValue(req.headers.get("cookie"), OAUTH_STATE_COOKIE_NAME);
  const verifiedState = verifySignedPayload<OAuthStateCookie>(rawCookie);

  if (
    !verifiedState ||
    !stateParam ||
    verifiedState.exp < Date.now() ||
    !safeCompareStrings(stateParam, verifiedState.nonce)
  ) {
    const msg = encodeURIComponent("Invalid or expired OAuth state (CSRF validation failed)");
    return NextResponse.redirect(new URL(`/?error=${msg}`, req.url));
  }

  try {
    const account = await instagramAdapter.completeConnect(code);
    const encrypted = encryptToken(account.accessToken);
    const expiresAt = account.expiresIn
      ? new Date(Date.now() + account.expiresIn * 1000).toISOString()
      : null;

    const { error: upsertErr } = await supabaseAdmin.from("social_accounts").upsert(
      {
        workspace_id: verifiedState.workspaceId,
        platform: account.platform,
        account_id: account.accountId,
        username: account.username,
        name: account.name ?? null,
        profile_picture_url: account.profilePictureUrl ?? null,
        encrypted_access_token: encrypted.encryptedData,
        token_iv: encrypted.iv,
        token_auth_tag: encrypted.authTag,
        token_expires_at: expiresAt,
        status: "connected",
        hourly_cap: 600,
        webhook_subscribed: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "platform,account_id" },
    );

    if (upsertErr) {
      throw new Error(`Database error saving account: ${upsertErr.message}`);
    }

    const response = NextResponse.redirect(new URL("/?connected=success", req.url));
    response.cookies.set(OAUTH_STATE_COOKIE_NAME, "", { path: "/", maxAge: 0 });
    return response;
  } catch (err: unknown) {
    const message = encodeURIComponent(err instanceof Error ? err.message : String(err));
    const response = NextResponse.redirect(new URL(`/?error=${message}`, req.url));
    response.cookies.set(OAUTH_STATE_COOKIE_NAME, "", { path: "/", maxAge: 0 });
    return response;
  }
}
