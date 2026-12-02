/**
 * Accounts API: List connected accounts and connect accounts with live Meta token validation.
 */

import { NextResponse } from "next/server";
import { env } from "@/config/env";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { encryptToken } from "@/channels/instagram/crypto";
import { metaClient } from "@/channels/instagram/meta-client";
import { auditService } from "@/modules/audit/audit.service";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const { data, error } = await supabaseAdmin
      .from("social_accounts")
      .select(
        "id, platform, account_id, username, name, profile_picture_url, status, hourly_cap, created_at",
      )
      .eq("workspace_id", session.workspaceId)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ accounts: data ?? [] });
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
      username?: string;
      accessToken?: string;
      accountId?: string;
      hourlyCap?: number;
      simulationMode?: boolean;
    };
    const { username, accessToken, accountId, hourlyCap = 600, simulationMode = false } = body;

    if (!accessToken || typeof accessToken !== "string") {
      return NextResponse.json({ error: "Access token is required" }, { status: 400 });
    }

    let finalAccountId = accountId;
    let finalUsername = username;
    let name: string | null = null;
    let profilePic: string | null = null;

    try {
      const profile = await metaClient.getMe(accessToken);
      if (!profile.id) {
        throw new Error("Meta profile lookup returned no Instagram account ID");
      }
      finalAccountId = profile.id;
      finalUsername = profile.username || username;
      name = profile.name ?? null;
      profilePic = profile.profile_picture_url ?? null;
    } catch (metaErr: unknown) {
      const allowSim = simulationMode && env.NODE_ENV !== "production";
      if (!allowSim) {
        const reason = metaErr instanceof Error ? metaErr.message : String(metaErr);
        return NextResponse.json(
          { error: `Invalid or expired Instagram access token: ${reason}` },
          { status: 400 },
        );
      }
      finalAccountId = finalAccountId || `ig_${Date.now()}`;
      finalUsername = finalUsername || "creator";
    }

    if (!finalAccountId || !finalUsername) {
      return NextResponse.json(
        { error: "Unable to resolve Instagram account ID and username" },
        { status: 400 },
      );
    }

    const encrypted = encryptToken(accessToken);
    const { data: saved, error } = await supabaseAdmin
      .from("social_accounts")
      .upsert(
        {
          workspace_id: session.workspaceId,
          platform: "instagram",
          account_id: finalAccountId,
          username: finalUsername.replace(/^@/, ""),
          name,
          profile_picture_url: profilePic,
          encrypted_access_token: encrypted.encryptedData,
          token_iv: encrypted.iv,
          token_auth_tag: encrypted.authTag,
          status: "connected",
          hourly_cap: Math.min(Math.max(Number(hourlyCap) || 600, 10), 1000),
          webhook_subscribed: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "platform,account_id" },
      )
      .select("id, platform, account_id, username, name, profile_picture_url, status, hourly_cap")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    void auditService.record(session.workspaceId, "account_connected", session.actorId, {
      accountId: saved.id,
      username: saved.username,
    });

    return NextResponse.json({ success: true, account: saved });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
