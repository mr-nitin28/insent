import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHmac } from "node:crypto";
import { env } from "@/config/env";
import { GET, POST } from "@/app/api/webhooks/linkedin/route";
import { computeLinkedInChallengeResponse } from "@/channels/linkedin/signature";
import { accountsService } from "@/modules/accounts/accounts.service";
import { automationsService } from "@/modules/automations/automations.service";
import { runsService } from "@/modules/runs/runs.service";
import type { AutomationRule } from "@/core/rules";

const TEST_LI_SECRET = "linkedin_test_client_secret_value";

function createSignedLinkedInRequest(body: object | string, secret = TEST_LI_SECRET): Request {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const sig = createHmac("sha256", secret).update(`hmacsha256=${raw}`, "utf8").digest("hex");
  return new Request("http://localhost:3000/api/webhooks/linkedin", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-li-signature": sig },
    body: raw,
  });
}

describe("integration/linkedin-webhook", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    (env as { LINKEDIN_CLIENT_SECRET?: string }).LINKEDIN_CLIENT_SECRET = TEST_LI_SECRET;
  });

  it("responds to LinkedIn GET challengeCode validation with HMAC-SHA256 hex digest", async () => {
    const code = "890e4665-4dfe-4ab1-b689-ed553bceeed0";
    const req = new Request(`http://localhost:3000/api/webhooks/linkedin?challengeCode=${code}`);
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { challengeCode: string; challengeResponse: string };
    expect(json.challengeCode).toBe(code);
    expect(json.challengeResponse).toBe(computeLinkedInChallengeResponse(code, TEST_LI_SECRET));
  });

  it("rejects POST payloads with invalid X-LI-Signature (HTTP 401)", async () => {
    const req = new Request("http://localhost:3000/api/webhooks/linkedin", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-li-signature": "0".repeat(64) },
      body: JSON.stringify({ type: "ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS", notifications: [] }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("ignores LIKE, ADMIN_COMMENT, and self-org comments while enqueuing matching COMMENT", async () => {
    vi.spyOn(accountsService, "findByPlatformId").mockResolvedValue({
      id: "acc-li-1",
      workspaceId: "ws-1",
      platform: "linkedin",
      accountId: "urn:li:organization:12345",
      username: "anozik",
      decryptedAccessToken: "li_tok",
      accountMetadata: { adminMemberUrn: "urn:li:person:admin_1" },
    });

    const mockRule: AutomationRule = {
      id: "rule-li-1",
      workspaceId: "ws-1",
      accountId: "acc-li-1",
      name: "LinkedIn Guide Rule",
      priority: 1,
      matchMode: "whole_word",
      keywords: ["guide"],
      triggerType: "comment",
      postScope: null,
      destinationRef: "https://anozik.com/guide",
      messageTemplate: "Hi {username}! Grab the guide here: {link}",
      status: "active",
      version: 1,
    };

    vi.spyOn(automationsService, "getActiveRulesForAccount").mockResolvedValue([mockRule]);
    const enqueueSpy = vi.spyOn(runsService, "enqueueRun").mockResolvedValue(true);

    const payload = {
      type: "ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS",
      notifications: [
        {
          notificationId: 1001,
          organizationalEntity: "urn:li:organization:12345",
          action: "LIKE",
          sourcePost: "urn:li:share:999",
        },
        {
          notificationId: 1002,
          organizationalEntity: "urn:li:organization:12345",
          action: "ADMIN_COMMENT",
          sourcePost: "urn:li:share:999",
          generatedActivity: "urn:li:comment:(urn:li:activity:999,11)",
        },
        {
          notificationId: 1003,
          organizationalEntity: "urn:li:organization:12345",
          action: "COMMENT",
          sourcePost: "urn:li:share:999",
          generatedActivity: "urn:li:comment:(urn:li:activity:999,12)",
          decoratedGeneratedActivity: {
            comment: {
              entity: "urn:li:comment:(urn:li:activity:999,12)",
              owner: "urn:li:person:prospect_77",
              object: "urn:li:share:999",
              message: { text: "Please send the guide!" },
            },
          },
        },
      ],
    };

    const res = await POST(createSignedLinkedInRequest(payload));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { enqueued: number };
    expect(json.enqueued).toBe(1);
    expect(enqueueSpy).toHaveBeenCalledTimes(1);
    expect(enqueueSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        channelPlatform: "linkedin",
        triggerType: "comment",
        commentId: "urn:li:comment:(urn:li:activity:999,12)",
        postId: "urn:li:share:999",
        piiExpiresAt: expect.any(Date),
      }),
    );
  });
});
