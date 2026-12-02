/**
 * Meta Deauthorize Callback Endpoint.
 * Verifies Meta signed_request, disconnects account, wipes encrypted tokens, and pauses rules.
 */

import { NextResponse } from "next/server";
import { verifyMetaSignedRequest } from "@/channels/instagram/signature";
import { supabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";

async function extractSignedRequest(req: Request): Promise<string | null> {
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const json = (await req.json().catch(() => ({}))) as { signed_request?: string };
    return json.signed_request ?? null;
  }
  const text = await req.text();
  const params = new URLSearchParams(text);
  return params.get("signed_request");
}

export async function POST(req: Request) {
  const signedRequest = await extractSignedRequest(req);
  const payload = verifyMetaSignedRequest(signedRequest);

  if (!payload || !payload.user_id) {
    return NextResponse.json({ error: "Invalid signed_request" }, { status: 401 });
  }

  const { data: accounts } = await supabaseAdmin
    .from("social_accounts")
    .select("id, workspace_id")
    .eq("platform", "instagram")
    .eq("account_id", payload.user_id);

  for (const acc of accounts ?? []) {
    await supabaseAdmin
      .from("social_accounts")
      .update({
        status: "disconnected",
        encrypted_access_token: "",
        token_iv: "",
        token_auth_tag: "",
        webhook_subscribed: false,
        updated_at: new Date().toISOString(),
      })
      .eq("id", acc.id);

    await supabaseAdmin
      .from("automation_rules")
      .update({ status: "paused", updated_at: new Date().toISOString() })
      .eq("account_id", acc.id);
  }

  return NextResponse.json({ success: true });
}
