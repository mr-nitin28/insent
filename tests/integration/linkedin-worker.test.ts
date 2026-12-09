import { describe, it, expect, vi, beforeEach } from "vitest";
import { workerPipeline } from "@/modules/worker/worker-pipeline";
import { runsService, type AutomationRunRow } from "@/modules/runs/runs.service";
import { accountsService } from "@/modules/accounts/accounts.service";
import { supabaseAdmin } from "@/lib/supabase";
import { linkedinAdapter } from "@/channels/linkedin/adapter";
import { mapLinkedInSendError } from "@/channels/linkedin/normalizer";
import { LinkedInApiError } from "@/channels/linkedin/http";

describe("integration/linkedin-worker", () => {
  const baseRun: AutomationRunRow = {
    id: "run-li-1",
    workspace_id: "ws-1",
    account_id: "acc-li-1",
    rule_id: "rule-li-1",
    trigger_type: "comment",
    channel_platform: "linkedin",
    comment_id: "urn:li:comment:(urn:li:activity:999,12)",
    commenter_id: "urn:li:person:prospect_77",
    commenter_username: "prospect_77",
    comment_text: "send guide",
    post_id: "urn:li:share:999",
    status: "sending",
    reason: null,
    attempts: 0,
    run_at: new Date().toISOString(),
    claimed_at: new Date().toISOString(),
    sent_at: null,
    message_id: null,
    created_at: new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString(),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(supabaseAdmin, "from").mockImplementation((table: string) => {
      if (table === "app_settings") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: { kill_switch_active: false } }),
            }),
          }),
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "social_accounts") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: "acc-li-1",
                    platform: "linkedin",
                    account_id: "urn:li:organization:12345",
                    hourly_cap: 30,
                    status: "connected",
                  },
                }),
            }),
          }),
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "automation_rules") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: "rule-li-1",
                    status: "active",
                    destination_ref: "https://anozik.com/guide",
                    message_template: "Hi {username}! Here is your guide: {link}",
                    public_reply_template: "Should never double reply on LinkedIn",
                  },
                }),
            }),
          }),
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "tracked_links") {
        return { insert: () => Promise.resolve({ error: null }) } as unknown as ReturnType<
          typeof supabaseAdmin.from
        >;
      }
      return {} as unknown as ReturnType<typeof supabaseAdmin.from>;
    });

    vi.spyOn(accountsService, "findByPlatformId").mockResolvedValue({
      id: "acc-li-1",
      workspaceId: "ws-1",
      platform: "linkedin",
      accountId: "urn:li:organization:12345",
      username: "anozik",
      decryptedAccessToken: "li_tok",
    });
    vi.spyOn(accountsService, "countSendsInLastHour").mockResolvedValue(2);
    vi.spyOn(accountsService, "countSendsToday").mockResolvedValue(10);
  });

  it("sends nested LinkedIn comment reply without Meta 6.5-day skip or duplicate public reply", async () => {
    const sendSpy = vi.spyOn(linkedinAdapter, "send").mockResolvedValueOnce({
      type: "sent",
      messageId: "urn:li:comment:(urn:li:activity:999,88)",
    });
    const markSpy = vi.spyOn(runsService, "markRunOutcome").mockResolvedValueOnce();

    const outcome = await workerPipeline.processRun(baseRun);
    expect(outcome).toBe("sent");
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(markSpy).toHaveBeenCalledWith(
      "run-li-1",
      "sent",
      1,
      expect.objectContaining({ messageId: "urn:li:comment:(urn:li:activity:999,88)" }),
    );
  });

  it("delays LinkedIn runs when daily UTC cap (150/day) is reached", async () => {
    vi.spyOn(accountsService, "countSendsToday").mockResolvedValueOnce(150);
    const markSpy = vi.spyOn(runsService, "markRunOutcome").mockResolvedValueOnce();

    const outcome = await workerPipeline.processRun(baseRun);
    expect(outcome).toBe("delayed");
    expect(markSpy).toHaveBeenCalledWith(
      "run-li-1",
      "pending",
      0,
      expect.objectContaining({ reason: expect.stringContaining("daily UTC cap") }),
    );
  });

  it("classifies LinkedIn HTTP 401, 403, 429 Retry-After, and timeouts accurately", () => {
    expect(mapLinkedInSendError(new LinkedInApiError(401, 65600, "Expired"))).toMatchObject({
      type: "failed",
      requiresReauth: true,
    });
    expect(mapLinkedInSendError(new LinkedInApiError(403, 100, "Forbidden"))).toMatchObject({
      type: "failed",
      isRestricted: true,
    });
    expect(mapLinkedInSendError(new LinkedInApiError(429, 0, "Throttle", 900))).toMatchObject({
      type: "retry",
      delaySeconds: 900,
    });
    expect(mapLinkedInSendError(new Error("AbortError: timeout"))).toMatchObject({
      type: "unknown",
    });
  });
});
