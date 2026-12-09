/**
 * LinkedIn OAuth Callback Endpoint.
 * Validates CSRF state cookie, exchanges code for 60d access + 365d refresh tokens,
 * encrypts credentials with AES-256-GCM, and saves Organization Page(s).
 */

import { NextResponse } from "next/server";
import { env } from "@/config/env";
import { linkedinAdapter } from "@/channels/linkedin/adapter";
import { encryptToken } from "@/lib/crypto";
import { supabaseAdmin } from "@/lib/supabase";
import { parseCookieValue, safeCompareStrings, signPayload, verifySignedPayload } from "@/lib/auth";
import type { LinkedInOrganization } from "@/channels/linkedin/types";

export const runtime = "nodejs";
const LINKEDIN_OAUTH_COOKIE_NAME = "li_oauth_state";
export const LINKEDIN_PENDING_ORGS_COOKIE = "li_pending_orgs";

interface OAuthStateCookie {
  readonly nonce: string;
  readonly workspaceId: string;
  readonly channel: string;
  readonly exp: number;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const stateParam = searchParams.get("state");
  const error = searchParams.get("error_description") || searchParams.get("error");

  if (error || !code) {
    const errorMsg = encodeURIComponent(error || "LinkedIn authorization code was missing");
    return NextResponse.redirect(new URL(`/?error=${errorMsg}`, req.url));
  }

  const rawCookie = parseCookieValue(req.headers.get("cookie"), LINKEDIN_OAUTH_COOKIE_NAME);
  const verifiedState = verifySignedPayload<OAuthStateCookie>(rawCookie);

  if (
    !verifiedState ||
    verifiedState.channel !== "linkedin" ||
    !stateParam ||
    verifiedState.exp < Date.now() ||
    !safeCompareStrings(stateParam, verifiedState.nonce)
  ) {
    const msg = encodeURIComponent(
      "Invalid or expired LinkedIn OAuth state (CSRF validation failed)",
    );
    return NextResponse.redirect(new URL(`/?error=${msg}`, req.url));
  }

  try {
    const account = await linkedinAdapter.completeConnect(code);
    const availableOrgs = (account.accountMetadata?.availableOrganizations ??
      []) as LinkedInOrganization[];

    if (availableOrgs.length > 1) {
      const pendingPayload = signPayload({
        workspaceId: verifiedState.workspaceId,
        accessToken: account.accessToken,
        expiresIn: account.expiresIn,
        refreshToken: account.refreshToken,
        refreshExpiresIn: account.refreshExpiresIn,
        adminMemberUrn: account.accountMetadata?.adminMemberUrn,
        adminName: account.accountMetadata?.adminName,
        organizations: availableOrgs,
        exp: Date.now() + 5 * 60 * 1000,
      });

      const response = NextResponse.redirect(new URL("/?linkedin_org_select=1", req.url));
      response.cookies.set(LINKEDIN_OAUTH_COOKIE_NAME, "", { path: "/", maxAge: 0 });
      response.cookies.set(LINKEDIN_PENDING_ORGS_COOKIE, pendingPayload, {
        httpOnly: true,
        sameSite: "lax",
        secure: env.NODE_ENV === "production",
        path: "/",
        maxAge: 300,
      });
      return response;
    }

    const encAccess = encryptToken(account.accessToken);
    const encRefresh = account.refreshToken ? encryptToken(account.refreshToken) : null;
    const nowIso = new Date().toISOString();

    const { error: upsertErr } = await supabaseAdmin.from("social_accounts").upsert(
      {
        workspace_id: verifiedState.workspaceId,
        platform: "linkedin",
        account_id: account.accountId,
        username: account.username,
        name: account.name ?? null,
        profile_picture_url: account.profilePictureUrl ?? null,
        encrypted_access_token: encAccess.encryptedData,
        token_iv: encAccess.iv,
        token_auth_tag: encAccess.authTag,
        token_expires_at: account.expiresIn
          ? new Date(Date.now() + account.expiresIn * 1000).toISOString()
          : null,
        encrypted_refresh_token: encRefresh?.encryptedData ?? null,
        refresh_token_iv: encRefresh?.iv ?? null,
        refresh_token_auth_tag: encRefresh?.authTag ?? null,
        refresh_token_expires_at: account.refreshExpiresIn
          ? new Date(Date.now() + account.refreshExpiresIn * 1000).toISOString()
          : null,
        account_type: account.accountType ?? "organization",
        account_metadata: account.accountMetadata ?? {},
        status: "connected",
        hourly_cap: 30,
        daily_cap: 150,
        webhook_subscribed: true,
        updated_at: nowIso,
      },
      { onConflict: "platform,account_id" },
    );

    if (upsertErr) {
      throw new Error(`Database error saving LinkedIn account: ${upsertErr.message}`);
    }

    const response = NextResponse.redirect(new URL("/?connected=linkedin", req.url));
    response.cookies.set(LINKEDIN_OAUTH_COOKIE_NAME, "", { path: "/", maxAge: 0 });
    return response;
  } catch (err: unknown) {
    const message = encodeURIComponent(err instanceof Error ? err.message : String(err));
    const response = NextResponse.redirect(new URL(`/?error=${message}`, req.url));
    response.cookies.set(LINKEDIN_OAUTH_COOKIE_NAME, "", { path: "/", maxAge: 0 });
    return response;
  }
}
