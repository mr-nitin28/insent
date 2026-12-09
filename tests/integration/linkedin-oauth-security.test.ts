import { describe, it, expect, vi, beforeEach } from "vitest";
import { env } from "@/config/env";
import { createSessionToken, SESSION_COOKIE_NAME, signPayload } from "@/lib/auth";
import { GET as liConnectGET } from "@/app/api/oauth/linkedin/connect/route";
import { GET as liCallbackGET } from "@/app/api/oauth/linkedin/callback/route";
import { POST as liSelectPOST } from "@/app/api/accounts/linkedin/select/route";
import { POST as createRulePOST } from "@/app/api/automations/route";
import { GET as mediaGET } from "@/app/api/accounts/media/route";
import { accountsService } from "@/modules/accounts/accounts.service";
import { automationsService } from "@/modules/automations/automations.service";
import { metaClient } from "@/channels/instagram/meta-client";
import { linkedinAdapter } from "@/channels/linkedin/adapter";

describe("integration/linkedin-oauth-security & cross-channel isolation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks LinkedIn OAuth connect with 503 when credentials are missing, and sets state cookie when configured", async () => {
    const mutableEnv = env as {
      DASHBOARD_PASSWORD?: string;
      LINKEDIN_CLIENT_ID?: string;
      LINKEDIN_CLIENT_SECRET?: string;
    };
    const prevPwd = mutableEnv.DASHBOARD_PASSWORD;
    const prevId = mutableEnv.LINKEDIN_CLIENT_ID;
    const prevSec = mutableEnv.LINKEDIN_CLIENT_SECRET;
    mutableEnv.DASHBOARD_PASSWORD = "qa_secret_password";
    mutableEnv.LINKEDIN_CLIENT_ID = undefined;
    mutableEnv.LINKEDIN_CLIENT_SECRET = undefined;

    try {
      const token = createSessionToken("ws-1", "qa");
      const headers = { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}` };

      const unconfigured = await liConnectGET(
        new Request("http://localhost:3000/api/oauth/linkedin/connect", { headers }),
      );
      expect(unconfigured.status).toBe(503);

      mutableEnv.LINKEDIN_CLIENT_ID = "li_app_id";
      mutableEnv.LINKEDIN_CLIENT_SECRET = "li_app_secret";
      const okRes = await liConnectGET(
        new Request("http://localhost:3000/api/oauth/linkedin/connect", { headers }),
      );
      expect(okRes.status).toBe(307);
      expect(okRes.headers.get("location")).toContain("linkedin.com/oauth/v2/authorize");
      expect(okRes.headers.get("set-cookie")).toContain("li_oauth_state=");
    } finally {
      mutableEnv.DASHBOARD_PASSWORD = prevPwd;
      mutableEnv.LINKEDIN_CLIENT_ID = prevId;
      mutableEnv.LINKEDIN_CLIENT_SECRET = prevSec;
    }
  });

  it("rejects cross-channel OAuth CSRF cookie replay on LinkedIn callback", async () => {
    const forgedIgState = signPayload({
      nonce: "nonce_123",
      workspaceId: "ws-1",
      channel: "instagram",
      exp: Date.now() + 60000,
    });

    const req = new Request(
      "http://localhost:3000/api/oauth/linkedin/callback?code=abc&state=nonce_123",
      {
        headers: { cookie: `li_oauth_state=${encodeURIComponent(forgedIgState)}` },
      },
    );
    const res = await liCallbackGET(req);
    expect(res.status).toBe(307);
    expect(decodeURIComponent(res.headers.get("location") ?? "")).toContain(
      "CSRF validation failed",
    );
  });

  it("blocks Workspace B from submitting Workspace A pending LinkedIn organizations", async () => {
    const mutableEnv = env as { DASHBOARD_PASSWORD?: string };
    const prev = mutableEnv.DASHBOARD_PASSWORD;
    mutableEnv.DASHBOARD_PASSWORD = "qa_secret_password";

    try {
      const wsAToken = signPayload({
        workspaceId: "ws-A",
        accessToken: "tok",
        organizations: [{ id: "1", urn: "urn:li:organization:1", localizedName: "Org A" }],
        exp: Date.now() + 60000,
      });
      const wsBSession = createSessionToken("ws-B", "attacker");

      const req = new Request("http://localhost:3000/api/accounts/linkedin/select", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(wsBSession)}; li_pending_orgs=${encodeURIComponent(wsAToken)}`,
        },
        body: JSON.stringify({ organizationUrns: ["urn:li:organization:1"] }),
      });

      const res = await liSelectPOST(req);
      expect(res.status).toBe(400);
    } finally {
      mutableEnv.DASHBOARD_PASSWORD = prev;
    }
  });

  it("skips Instagram shortcode lookup for LinkedIn URNs while keeping it active for Instagram", async () => {
    const mutableEnv = env as { DASHBOARD_PASSWORD?: string };
    const prev = mutableEnv.DASHBOARD_PASSWORD;
    mutableEnv.DASHBOARD_PASSWORD = "qa_secret_password";

    const metaMediaSpy = vi.spyOn(metaClient, "fetchUserMedia").mockResolvedValue({
      data: [
        {
          id: "179001",
          permalink: "https://instagram.com/p/C999/",
          timestamp: new Date().toISOString(),
        },
      ],
    });
    vi.spyOn(automationsService, "validateDestination").mockResolvedValue("https://anozik.com/go");
    const createRuleSpy = vi
      .spyOn(automationsService, "createRule")
      .mockImplementation(async (c) => ({
        ...c,
        id: "rule-new",
        version: 1,
      }));

    try {
      const session = createSessionToken("ws-1", "qa");
      vi.spyOn(accountsService, "findById").mockResolvedValueOnce({
        id: "acc-li-1",
        workspaceId: "ws-1",
        platform: "linkedin",
        accountId: "urn:li:organization:123",
        username: "anozik",
        decryptedAccessToken: "li_tok",
      });

      const liRes = await createRulePOST(
        new Request("http://localhost:3000/api/automations", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(session)}`,
          },
          body: JSON.stringify({
            accountId: "acc-li-1",
            name: "LI URN Rule",
            keywords: ["guide"],
            targetMediaIds: ["urn:li:share:999888"],
            destinationRef: "https://anozik.com/go",
            messageTemplate: "Hi {username} {link}",
          }),
        }),
      );
      expect(liRes.status).toBe(201);
      expect(metaMediaSpy).not.toHaveBeenCalled();

      vi.spyOn(accountsService, "findById").mockResolvedValue({
        id: "acc-ig-1",
        workspaceId: "ws-1",
        platform: "instagram",
        accountId: "178414000",
        username: "ig_brand",
        decryptedAccessToken: "ig_tok",
      });

      const igRes = await createRulePOST(
        new Request("http://localhost:3000/api/automations", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(session)}`,
          },
          body: JSON.stringify({
            accountId: "acc-ig-1",
            name: "IG Shortcode Rule",
            keywords: ["guide"],
            targetMediaIds: ["C999"],
            destinationRef: "https://anozik.com/go",
            messageTemplate: "Hi @{username} {link}",
          }),
        }),
      );
      expect(igRes.status).toBe(201);
      expect(metaMediaSpy).toHaveBeenCalledTimes(1);
      expect(createRuleSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ targetMediaIds: ["179001"] }),
      );
    } finally {
      mutableEnv.DASHBOARD_PASSWORD = prev;
    }
  });

  it("routes /api/accounts/media to linkedinAdapter for LinkedIn and enforces workspace isolation", async () => {
    const mutableEnv = env as { DASHBOARD_PASSWORD?: string };
    const prev = mutableEnv.DASHBOARD_PASSWORD;
    mutableEnv.DASHBOARD_PASSWORD = "qa_secret_password";

    const liFetchSpy = vi.spyOn(linkedinAdapter, "fetchContent").mockResolvedValueOnce({
      media: [{ id: "urn:li:share:555", caption: "B2B Post", mediaProductType: "POST" }],
    });
    const metaSpy = vi.spyOn(metaClient, "fetchUserMedia");

    try {
      const session = createSessionToken("ws-1", "qa");
      vi.spyOn(accountsService, "findById").mockResolvedValueOnce({
        id: "acc-li-2",
        workspaceId: "ws-1",
        platform: "linkedin",
        accountId: "urn:li:organization:555",
        username: "anozik",
        decryptedAccessToken: "li_tok",
      });

      const okRes = await mediaGET(
        new Request("http://localhost:3000/api/accounts/media?accountId=acc-li-2", {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(session)}` },
        }),
      );
      expect(okRes.status).toBe(200);
      expect(liFetchSpy).toHaveBeenCalledTimes(1);
      expect(metaSpy).not.toHaveBeenCalled();

      vi.spyOn(accountsService, "findById").mockResolvedValueOnce({
        id: "acc-other",
        workspaceId: "ws-OTHER",
        platform: "linkedin",
        accountId: "urn:li:organization:999",
        username: "other",
        decryptedAccessToken: "other_tok",
      });
      const forbiddenRes = await mediaGET(
        new Request("http://localhost:3000/api/accounts/media?accountId=acc-other", {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(session)}` },
        }),
      );
      expect(forbiddenRes.status).toBe(404);
    } finally {
      mutableEnv.DASHBOARD_PASSWORD = prev;
    }
  });
});
