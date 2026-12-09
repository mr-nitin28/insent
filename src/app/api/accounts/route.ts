/**
 * Accounts API: List connected accounts and connect Instagram or LinkedIn accounts.
 */

import { NextResponse } from "next/server";
import { env } from "@/config/env";
import { supabaseAdmin } from "@/lib/supabase";
import { isMissingSchemaError } from "@/lib/supabase-errors";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { encryptToken } from "@/lib/crypto";
import { metaClient } from "@/channels/instagram/meta-client";
import { linkedinClient } from "@/channels/linkedin/client";
import { auditService } from "@/modules/audit/audit.service";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    let res = await supabaseAdmin
      .from("social_accounts")
      .select(
        "id, platform, account_id, username, name, profile_picture_url, status, hourly_cap, daily_cap, account_type, account_metadata, created_at",
      )
      .eq("workspace_id", session.workspaceId)
      .order("created_at", { ascending: false });

    if (res.error && isMissingSchemaError(res.error)) {
      res = (await supabaseAdmin
        .from("social_accounts")
        .select(
          "id, platform, account_id, username, name, profile_picture_url, status, hourly_cap, created_at",
        )
        .eq("workspace_id", session.workspaceId)
        .order("created_at", { ascending: false })) as unknown as typeof res;
    }

    if (res.error) return NextResponse.json({ error: res.error.message }, { status: 500 });
    return NextResponse.json({ accounts: res.data ?? [] });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const body = (await req.json()) as {
      platform?: "instagram" | "linkedin";
      username?: string;
      accessToken?: string;
      accountId?: string;
      hourlyCap?: number;
      dailyCap?: number;
      simulationMode?: boolean;
    };
    const platform = body.platform === "linkedin" ? "linkedin" : "instagram";
    const { username, accessToken, accountId, simulationMode = false } = body;

    if (!accessToken || typeof accessToken !== "string") {
      return NextResponse.json({ error: "Access token is required" }, { status: 400 });
    }

    let finalAccountId = accountId;
    let finalUsername = username;
    let name: string | null = null;
    let profilePic: string | null = null;
    let accountType = platform === "linkedin" ? "organization" : "creator";
    let accountMetadata: Record<string, unknown> = {};

    try {
      if (platform === "linkedin") {
        const [userInfo, orgs] = await Promise.all([
          linkedinClient.fetchUserInfo(accessToken),
          linkedinClient.fetchAdminOrganizations(accessToken).catch(() => []),
        ]);
        const targetOrg = accountId
          ? orgs.find((o) => o.urn === accountId || o.id === accountId)
          : orgs[0];
        if (targetOrg) {
          finalAccountId = targetOrg.urn;
          finalUsername = targetOrg.vanityName || targetOrg.id;
          name = targetOrg.localizedName;
          accountMetadata = {
            organizationUrn: targetOrg.urn,
            adminMemberUrn: `urn:li:person:${userInfo.sub}`,
            messagingMode: "hitl_dm_copilot",
          };
        } else {
          finalAccountId = `urn:li:person:${userInfo.sub}`;
          finalUsername = userInfo.vanityName || userInfo.sub;
          name = userInfo.name ?? null;
          profilePic = userInfo.picture ?? null;
          accountType = "member";
          accountMetadata = { personUrn: finalAccountId, messagingMode: "hitl_dm_copilot" };
        }
      } else {
        const profile = await metaClient.getMe(accessToken);
        if (!profile.id) throw new Error("Meta profile lookup returned no Instagram account ID");
        finalAccountId = profile.id;
        finalUsername = profile.username || username;
        name = profile.name ?? null;
        profilePic = profile.profile_picture_url ?? null;
      }
    } catch (providerErr: unknown) {
      const allowSim = simulationMode && env.NODE_ENV !== "production";
      if (!allowSim) {
        const reason = providerErr instanceof Error ? providerErr.message : String(providerErr);
        return NextResponse.json(
          { error: `Invalid or expired ${platform} access token: ${reason}` },
          { status: 400 },
        );
      }
      finalAccountId =
        finalAccountId ||
        (platform === "linkedin" ? `urn:li:organization:${Date.now()}` : `ig_${Date.now()}`);
      finalUsername = finalUsername || (platform === "linkedin" ? "company-page" : "creator");
      if (platform === "linkedin") {
        accountMetadata = { organizationUrn: finalAccountId, messagingMode: "hitl_dm_copilot" };
      }
    }

    if (!finalAccountId || !finalUsername) {
      return NextResponse.json(
        { error: `Unable to resolve ${platform} account ID and username` },
        { status: 400 },
      );
    }

    const defaultHourly = platform === "linkedin" ? 30 : 600;
    const defaultDaily = platform === "linkedin" ? 150 : 5000;
    const encrypted = encryptToken(accessToken);

    const basePayload = {
      workspace_id: session.workspaceId,
      platform,
      account_id: finalAccountId,
      username: finalUsername.replace(/^@/, ""),
      name,
      profile_picture_url: profilePic,
      encrypted_access_token: encrypted.encryptedData,
      token_iv: encrypted.iv,
      token_auth_tag: encrypted.authTag,
      status: "connected",
      hourly_cap: Math.min(Math.max(Number(body.hourlyCap) || defaultHourly, 5), 1000),
      webhook_subscribed: true,
      updated_at: new Date().toISOString(),
    };

    let savedRes = await supabaseAdmin
      .from("social_accounts")
      .upsert(
        {
          ...basePayload,
          account_type: accountType,
          daily_cap: Math.min(Math.max(Number(body.dailyCap) || defaultDaily, 10), 10000),
          account_metadata: accountMetadata,
        },
        { onConflict: "platform,account_id" },
      )
      .select("id, platform, account_id, username, name, profile_picture_url, status, hourly_cap")
      .single();

    if (savedRes.error && isMissingSchemaError(savedRes.error)) {
      savedRes = await supabaseAdmin
        .from("social_accounts")
        .upsert(basePayload, { onConflict: "platform,account_id" })
        .select("id, platform, account_id, username, name, profile_picture_url, status, hourly_cap")
        .single();
    }

    if (savedRes.error)
      return NextResponse.json({ error: savedRes.error.message }, { status: 500 });

    void auditService.record(session.workspaceId, "account_connected", session.actorId, {
      accountId: savedRes.data.id,
      platform,
      username: savedRes.data.username,
    });

    return NextResponse.json({ success: true, account: savedRes.data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
