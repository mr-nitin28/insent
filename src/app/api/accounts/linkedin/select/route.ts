/**
 * LinkedIn Multi-Organization Selection API.
 * Reads signed pending orgs cookie from OAuth callback and connects operator-selected Pages.
 */

import { NextResponse } from "next/server";
import { encryptToken } from "@/lib/crypto";
import { linkedinClient } from "@/channels/linkedin/client";
import type { LinkedInOrganization } from "@/channels/linkedin/types";
import {
  parseCookieValue,
  resolveWorkspaceSession,
  unauthorizedResponse,
  verifySignedPayload,
} from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { auditService } from "@/modules/audit/audit.service";

export const runtime = "nodejs";
const LINKEDIN_PENDING_ORGS_COOKIE = "li_pending_orgs";

interface PendingOrgsCookie {
  readonly workspaceId: string;
  readonly accessToken: string;
  readonly expiresIn?: number;
  readonly refreshToken?: string;
  readonly refreshExpiresIn?: number;
  readonly adminMemberUrn?: string;
  readonly adminName?: string;
  readonly organizations: readonly LinkedInOrganization[];
  readonly exp: number;
}

export async function GET(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  const raw = parseCookieValue(req.headers.get("cookie"), LINKEDIN_PENDING_ORGS_COOKIE);
  const pending = verifySignedPayload<PendingOrgsCookie>(raw);
  if (!pending || pending.exp < Date.now() || pending.workspaceId !== session.workspaceId) {
    return NextResponse.json({ organizations: [] });
  }

  return NextResponse.json({ organizations: pending.organizations });
}

export async function POST(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  const raw = parseCookieValue(req.headers.get("cookie"), LINKEDIN_PENDING_ORGS_COOKIE);
  const pending = verifySignedPayload<PendingOrgsCookie>(raw);
  if (!pending || pending.exp < Date.now() || pending.workspaceId !== session.workspaceId) {
    return NextResponse.json({ error: "LinkedIn organization selection expired" }, { status: 400 });
  }

  const body = (await req.json().catch(() => ({}))) as { organizationUrns?: string[] };
  const selectedUrns = new Set(body.organizationUrns ?? []);
  const targets = pending.organizations.filter((org) => selectedUrns.has(org.urn));

  if (targets.length === 0) {
    return NextResponse.json(
      { error: "Select at least one LinkedIn Company Page" },
      { status: 400 },
    );
  }

  const encAccess = encryptToken(pending.accessToken);
  const encRefresh = pending.refreshToken ? encryptToken(pending.refreshToken) : null;
  const nowIso = new Date().toISOString();

  for (const org of targets) {
    if (pending.adminMemberUrn) {
      await linkedinClient
        .subscribeOrgNotifications(org.urn, pending.adminMemberUrn, pending.accessToken)
        .catch(() => {});
    }

    const { error } = await supabaseAdmin.from("social_accounts").upsert(
      {
        workspace_id: session.workspaceId,
        platform: "linkedin",
        account_id: org.urn,
        username: org.vanityName || org.id,
        name: org.localizedName,
        profile_picture_url: org.logoUrl ?? null,
        encrypted_access_token: encAccess.encryptedData,
        token_iv: encAccess.iv,
        token_auth_tag: encAccess.authTag,
        token_expires_at: pending.expiresIn
          ? new Date(Date.now() + pending.expiresIn * 1000).toISOString()
          : null,
        encrypted_refresh_token: encRefresh?.encryptedData ?? null,
        refresh_token_iv: encRefresh?.iv ?? null,
        refresh_token_auth_tag: encRefresh?.authTag ?? null,
        refresh_token_expires_at: pending.refreshExpiresIn
          ? new Date(Date.now() + pending.refreshExpiresIn * 1000).toISOString()
          : null,
        account_type: "organization",
        account_metadata: {
          organizationUrn: org.urn,
          adminMemberUrn: pending.adminMemberUrn,
          adminName: pending.adminName,
          messagingMode: "hitl_dm_copilot",
        },
        status: "connected",
        hourly_cap: 30,
        daily_cap: 150,
        webhook_subscribed: true,
        updated_at: nowIso,
      },
      { onConflict: "platform,account_id" },
    );

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  void auditService.record(session.workspaceId, "linkedin_orgs_connected", session.actorId, {
    count: targets.length,
    urns: targets.map((t) => t.urn),
  });

  const response = NextResponse.json({ success: true, connected: targets.length });
  response.cookies.set(LINKEDIN_PENDING_ORGS_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}
