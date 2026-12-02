/**
 * Meta User Data Deletion Callback Endpoint.
 * Verifies signed_request, redacts personal data, and returns Meta-compliant confirmation payload.
 */

import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { env } from "@/config/env";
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

  const confirmationCode = `del_${randomBytes(8).toString("hex")}`;

  // Redact commenter PII where user is either account owner or commenter
  const { data: accounts } = await supabaseAdmin
    .from("social_accounts")
    .select("id")
    .eq("platform", "instagram")
    .eq("account_id", payload.user_id);

  for (const acc of accounts ?? []) {
    await supabaseAdmin
      .from("automation_runs")
      .update({
        commenter_id: null,
        commenter_username: "[deleted]",
        comment_text: "[deleted]",
        updated_at: new Date().toISOString(),
      })
      .eq("account_id", acc.id);
  }

  await supabaseAdmin
    .from("automation_runs")
    .update({
      commenter_id: null,
      commenter_username: "[deleted]",
      comment_text: "[deleted]",
      updated_at: new Date().toISOString(),
    })
    .eq("commenter_id", payload.user_id);

  const statusUrl = `${env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/?deletion=${confirmationCode}`;
  return NextResponse.json({ url: statusUrl, confirmation_code: confirmationCode });
}
