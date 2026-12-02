import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHmac } from "node:crypto";
import { env } from "@/config/env";
import { verifyMetaSignedRequest } from "@/channels/instagram/signature";
import { metaClient } from "@/channels/instagram/meta-client";
import { POST as deauthorizePOST } from "@/app/api/webhooks/deauthorize/route";
import { POST as deletionPOST } from "@/app/api/webhooks/data-deletion/route";
import { GET as oauthCallbackGET } from "@/app/api/oauth/callback/route";
import { supabaseAdmin } from "@/lib/supabase";

function buildSignedRequest(payload: object, secret = env.INSTAGRAM_APP_SECRET): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(encodedPayload).digest("base64url");
  return `${sig}.${encodedPayload}`;
}

describe("integration/security-auth-compliance", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("includes messaging permission in Instagram OAuth authorize scope", () => {
    const authUrl = metaClient.buildAuthorizeUrl("nonce_123");
    expect(authUrl).toContain("instagram_business_basic");
    expect(authUrl).toContain("instagram_business_manage_comments");
    expect(authUrl).toContain("instagram_business_manage_messages");
  });

  it("rejects OAuth callback requests with missing or mismatched CSRF state cookie", async () => {
    const req = new Request("http://localhost:3000/api/oauth/callback?code=abc&state=tampered");
    const res = await oauthCallbackGET(req);
    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(decodeURIComponent(location)).toContain("CSRF validation failed");
  });

  it("verifies valid Meta signed_request and rejects tampered payloads", () => {
    const signed = buildSignedRequest({ user_id: "17841499", algorithm: "HMAC-SHA256" });
    const parsed = verifyMetaSignedRequest(signed);
    expect(parsed?.user_id).toBe("17841499");

    const [, payload] = signed.split(".");
    expect(verifyMetaSignedRequest(`invalidSig.${payload}`)).toBeNull();
  });

  it("handles Meta deauthorize callback by disconnecting account and wiping tokens", async () => {
    const updateAccountSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    const updateRulesSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });

    vi.spyOn(supabaseAdmin, "from").mockImplementation((table: string) => {
      if (table === "social_accounts") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => Promise.resolve({ data: [{ id: "acc-1", workspace_id: "ws-1" }] }),
            }),
          }),
          update: updateAccountSpy,
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "automation_rules") {
        return { update: updateRulesSpy } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      return {} as unknown as ReturnType<typeof supabaseAdmin.from>;
    });

    const signedRequest = buildSignedRequest({ user_id: "17841499", algorithm: "HMAC-SHA256" });
    const req = new Request("http://localhost:3000/api/webhooks/deauthorize", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ signed_request: signedRequest }).toString(),
    });

    const res = await deauthorizePOST(req);
    expect(res.status).toBe(200);
    expect(updateAccountSpy).toHaveBeenCalledWith(
      expect.objectContaining({ status: "disconnected", encrypted_access_token: "" }),
    );
    expect(updateRulesSpy).toHaveBeenCalledWith(expect.objectContaining({ status: "paused" }));
  });

  it("handles Meta data-deletion callback with confirmation_code and PII redaction", async () => {
    const updateRunsSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });

    vi.spyOn(supabaseAdmin, "from").mockImplementation((table: string) => {
      if (table === "social_accounts") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => Promise.resolve({ data: [{ id: "acc-1" }] }),
            }),
          }),
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "automation_runs") {
        return { update: updateRunsSpy } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      return {} as unknown as ReturnType<typeof supabaseAdmin.from>;
    });

    const signedRequest = buildSignedRequest({ user_id: "17841499", algorithm: "HMAC-SHA256" });
    const req = new Request("http://localhost:3000/api/webhooks/data-deletion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signed_request: signedRequest }),
    });

    const res = await deletionPOST(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { url: string; confirmation_code: string };
    expect(json.confirmation_code).toMatch(/^del_/);
    expect(json.url).toContain(json.confirmation_code);
    expect(updateRunsSpy).toHaveBeenCalledWith(
      expect.objectContaining({ commenter_username: "[deleted]" }),
    );
  });
});
