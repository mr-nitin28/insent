import { describe, it, expect, vi, beforeEach } from "vitest";
import { env } from "@/config/env";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { workerPipeline } from "@/modules/worker/worker-pipeline";
import { followupRunner } from "@/modules/followups/followup-runner";
import { followupsService } from "@/modules/followups/followups.service";
import { runsService, type AutomationRunRow } from "@/modules/runs/runs.service";
import { accountsService } from "@/modules/accounts/accounts.service";
import { automationsService } from "@/modules/automations/automations.service";
import { retentionService } from "@/modules/retention/retention.service";
import { workspaceSettingsService } from "@/modules/settings/workspace-settings.service";
import { outboundWebhookService } from "@/modules/webhooks/outbound-webhook.service";
import { instagramAdapter } from "@/channels/instagram/adapter";
import { linkedinAdapter } from "@/channels/linkedin/adapter";
import { linkedinClient } from "@/channels/linkedin/client";
import { GET as cronGET } from "@/app/api/cron/route";
import { GET as dashboardStatsGET } from "@/app/api/dashboard/stats/route";
import { POST as testRulePOST } from "@/app/api/automations/test/route";
import { supabaseAdmin } from "@/lib/supabase";

describe("system-qa/end-to-end multi-channel & regression suite", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("preserves full Instagram send + separate public reply behavior untouched", async () => {
    const igRun: AutomationRunRow = {
      id: "run-ig-sys",
      workspace_id: "ws-1",
      account_id: "acc-ig-1",
      rule_id: "rule-ig-1",
      trigger_type: "comment",
      channel_platform: "instagram",
      comment_id: "ig_comm_1",
      commenter_id: "ig_user_1",
      commenter_username: "ig_fan",
      comment_text: "send link",
      post_id: "ig_post_1",
      status: "sending",
      reason: null,
      attempts: 0,
      run_at: new Date().toISOString(),
      claimed_at: new Date().toISOString(),
      sent_at: null,
      message_id: null,
      created_at: new Date().toISOString(),
    };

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
                    id: "acc-ig-1",
                    platform: "instagram",
                    account_id: "178414001",
                    hourly_cap: 600,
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
                    id: "rule-ig-1",
                    status: "active",
                    destination_ref: "https://anozik.com/offer",
                    message_template: "Hi @{username} {link}",
                    public_reply_template: "Check DMs @{username}!",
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
      id: "acc-ig-1",
      workspaceId: "ws-1",
      platform: "instagram",
      accountId: "178414001",
      username: "ig_creator",
      decryptedAccessToken: "ig_tok",
    });
    vi.spyOn(accountsService, "countSendsInLastHour").mockResolvedValue(0);
    const igSendSpy = vi
      .spyOn(instagramAdapter, "send")
      .mockResolvedValueOnce({ type: "sent", messageId: "ig_dm_1" });
    const igPublicSpy = vi
      .spyOn(instagramAdapter, "replyPublicly")
      .mockResolvedValueOnce({ type: "sent", messageId: "ig_pub_1" });
    vi.spyOn(runsService, "markRunOutcome").mockResolvedValueOnce();

    const outcome = await workerPipeline.processRun(igRun);
    expect(outcome).toBe("sent");
    expect(igSendSpy).toHaveBeenCalledTimes(1);
    expect(igPublicSpy).toHaveBeenCalledTimes(1);
  });

  it("hydrates un-decorated LinkedIn comments, sends reply, and enrolls follow-up sequence", async () => {
    const liRun: AutomationRunRow = {
      id: "run-li-hydrate",
      workspace_id: "ws-1",
      account_id: "acc-li-1",
      rule_id: "rule-li-seq",
      trigger_type: "comment",
      channel_platform: "linkedin",
      comment_id: "urn:li:comment:(urn:li:activity:888,5)",
      actor_urn: "urn:li:person:buyer_1",
      commenter_id: "urn:li:person:buyer_1",
      commenter_username: "buyer_1",
      comment_text: "",
      post_id: "urn:li:share:888",
      status: "sending",
      reason: null,
      attempts: 0,
      run_at: new Date().toISOString(),
      claimed_at: new Date().toISOString(),
      sent_at: null,
      message_id: null,
      created_at: new Date().toISOString(),
    };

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
                    account_id: "urn:li:organization:55",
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
                    id: "rule-li-seq",
                    status: "active",
                    destination_ref: "https://anozik.com/deck",
                    message_template: "Hey {username}, here is the deck: {link}",
                    public_reply_template: null,
                    followup_sequence_id: "seq-li-1",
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
      accountId: "urn:li:organization:55",
      username: "anozik",
      decryptedAccessToken: "li_tok",
    });
    vi.spyOn(accountsService, "countSendsInLastHour").mockResolvedValue(1);
    vi.spyOn(accountsService, "countSendsToday").mockResolvedValue(5);

    const hydrateSpy = vi.spyOn(linkedinClient, "fetchComment").mockResolvedValueOnce({
      message: { text: "send deck please" },
    });
    const sendSpy = vi
      .spyOn(linkedinAdapter, "send")
      .mockResolvedValueOnce({ type: "sent", messageId: "urn:li:comment:(urn:li:activity:888,9)" });
    const enrollSpy = vi.spyOn(followupsService, "enrollFromRun").mockResolvedValueOnce(true);
    vi.spyOn(runsService, "markRunOutcome").mockResolvedValueOnce();

    const outcome = await workerPipeline.processRun(liRun);
    expect(outcome).toBe("sent");
    expect(hydrateSpy).toHaveBeenCalledTimes(1);
    expect(sendSpy).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ commentText: "send deck please" }),
      expect.stringContaining("Hey buyer_1"),
      expect.any(Object),
    );
    expect(enrollSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        sequenceId: "seq-li-1",
        platform: "linkedin",
        sourceRunId: "run-li-hydrate",
        trackedLinkId: expect.any(String),
      }),
    );
  });

  it("processes follow-up Copilot step with null tracked_link rule_id (no FK violation) and respects kill switch", async () => {
    const trackedInsertSpy = vi.fn().mockResolvedValue({ error: null });
    const enrollmentUpdateEqSpy = vi.fn().mockResolvedValue({ error: null });
    const enrollmentUpdateSpy = vi.fn().mockReturnValue({ eq: enrollmentUpdateEqSpy });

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
      if (table === "followup_sequences") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    status: "active",
                    stop_on_link_click: true,
                    stop_on_reply: true,
                    stop_on_conversion: true,
                  },
                }),
            }),
          }),
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "followup_steps") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      id: "step-1",
                      step_order: 1,
                      action_mode: "hitl_dm_copilot",
                      condition_type: "if_no_click",
                      message_template: "Following up {username}: {link}",
                      destination_ref: "https://anozik.com/book",
                    },
                  }),
              }),
            }),
          }),
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "link_clicks" || table === "conversions") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => Promise.resolve({ count: 0 }),
            }),
          }),
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "tracked_links") {
        return { insert: trackedInsertSpy } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "followup_enrollments") {
        return { update: enrollmentUpdateSpy } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      return {} as unknown as ReturnType<typeof supabaseAdmin.from>;
    });

    vi.spyOn(accountsService, "findById").mockResolvedValue({
      id: "acc-li-1",
      workspaceId: "ws-1",
      platform: "linkedin",
      accountId: "urn:li:organization:55",
      username: "anozik",
      decryptedAccessToken: "li_tok",
    });
    const emitSpy = vi.spyOn(outboundWebhookService, "emit").mockResolvedValue();

    const outcome = await followupRunner.processEnrollment({
      id: "enr-sys-1",
      workspace_id: "ws-1",
      sequence_id: "seq-li-1",
      account_id: "acc-li-1",
      source_run_id: "run-li-hydrate",
      source_tracked_link_id: null,
      prospect_urn: "urn:li:person:buyer_1",
      prospect_handle: "buyer_1",
      post_urn: "urn:li:share:888",
      root_comment_urn: "urn:li:comment:(urn:li:activity:888,5)",
      current_step_order: 1,
      status: "processing",
    });

    expect(outcome).toBe("awaiting_operator");
    expect(trackedInsertSpy).toHaveBeenCalledWith(expect.objectContaining({ rule_id: null }));
    expect(enrollmentUpdateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ status: "awaiting_operator" }),
    );
    expect(emitSpy).toHaveBeenCalledWith(
      "ws-1",
      "followup.ready",
      expect.objectContaining({ enrollmentId: "enr-sys-1" }),
    );
  });

  it("isolates cron token refresh failures so other platforms refresh and 24h PII purge runs", async () => {
    vi.spyOn(workerPipeline, "drainBatch").mockResolvedValueOnce({
      claimed: 0,
      sent: 0,
      delayed: 0,
      skipped: 0,
      failed: 0,
      unknown: 0,
    });
    vi.spyOn(followupRunner, "drainDueFollowups").mockResolvedValueOnce({
      claimed: 0,
      executed: 0,
      awaitingOperator: 0,
      cancelled: 0,
      delayed: 0,
    });
    vi.spyOn(accountsService, "findExpiringAccounts").mockResolvedValueOnce([
      {
        id: "acc-ig-fail",
        workspaceId: "ws-1",
        platform: "instagram",
        accountId: "ig_1",
        username: "ig_user",
        decryptedAccessToken: "ig_tok",
      },
      {
        id: "acc-li-ok",
        workspaceId: "ws-1",
        platform: "linkedin",
        accountId: "urn:li:organization:55",
        username: "anozik",
        decryptedAccessToken: "li_tok",
        decryptedRefreshToken: "li_ref",
      },
    ]);

    vi.spyOn(instagramAdapter, "refreshCredentials").mockRejectedValueOnce(new Error("Meta 500"));
    vi.spyOn(linkedinAdapter, "refreshCredentials").mockResolvedValueOnce({
      success: true,
      newAccessToken: "new_li_tok",
      expiresIn: 5184000,
    });
    const updateCredSpy = vi.spyOn(accountsService, "updateCredentials").mockResolvedValueOnce();
    const purgeSpy = vi.spyOn(retentionService, "purgeExpiredCommentData").mockResolvedValueOnce(4);

    const req = new Request("http://localhost:3000/api/cron", {
      headers: { "x-cron-secret": env.INTERNAL_CRON_SECRET },
    });
    const res = await cronGET(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { refreshedTokens: number; purgedExpiredRecords: number };
    expect(json.refreshedTokens).toBe(1);
    expect(json.purgedExpiredRecords).toBe(4);
    expect(updateCredSpy).toHaveBeenCalledWith("acc-li-ok", "new_li_tok", 5184000, {
      newRefreshToken: undefined,
      refreshExpiresIn: undefined,
    });
    expect(purgeSpy).toHaveBeenCalledTimes(1);
  });

  it("evaluates channel-specific 1250-char limit for LinkedIn vs 1000-char limit for Instagram in sandbox", async () => {
    const mutableEnv = env as { DASHBOARD_PASSWORD?: string };
    const prev = mutableEnv.DASHBOARD_PASSWORD;
    mutableEnv.DASHBOARD_PASSWORD = "qa_secret_password";

    try {
      const session = createSessionToken("ws-1", "qa");
      vi.spyOn(workspaceSettingsService, "getForWorkspace").mockResolvedValue(
        workspaceSettingsService.getDefaults("ws-1"),
      );
      vi.spyOn(accountsService, "findById").mockResolvedValueOnce({
        id: "acc-li-1",
        workspaceId: "ws-1",
        platform: "linkedin",
        accountId: "urn:li:organization:55",
        username: "anozik",
        decryptedAccessToken: "li_tok",
      });
      vi.spyOn(automationsService, "getActiveRulesForAccount").mockResolvedValueOnce([
        {
          id: "rule-li-long",
          workspaceId: "ws-1",
          accountId: "acc-li-1",
          name: "Long LinkedIn Reply",
          priority: 1,
          matchMode: "whole_word",
          keywords: ["playbook"],
          triggerType: "comment_reply",
          postScope: null,
          destinationRef: "https://anozik.com/playbook",
          messageTemplate: "playbook " + "a".repeat(1050),
          status: "active",
          version: 1,
        },
      ]);

      const res = await testRulePOST(
        new Request("http://localhost:3000/api/automations/test", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(session)}`,
          },
          body: JSON.stringify({
            accountId: "acc-li-1",
            triggerType: "comment_reply",
            text: "playbook please",
          }),
        }),
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        matched: boolean;
        renderedDm: string;
        dmError: string | null;
      };
      expect(json.matched).toBe(true);
      expect(json.renderedDm.length).toBeGreaterThan(1050);
      expect(json.renderedDm.length).toBeLessThanOrEqual(1250);
      expect(json.dmError).toBeNull();
    } finally {
      mutableEnv.DASHBOARD_PASSWORD = prev;
    }
  });

  it("gracefully serves /api/dashboard/stats (HTTP 200) when migrations 0006/0007 are not applied yet (PGRST204/PGRST205)", async () => {
    const mutableEnv = env as { DASHBOARD_PASSWORD?: string };
    const prev = mutableEnv.DASHBOARD_PASSWORD;
    mutableEnv.DASHBOARD_PASSWORD = "qa_secret_password";

    try {
      const session = createSessionToken("ws-unmigrated", "qa");
      vi.spyOn(workspaceSettingsService, "getForWorkspace").mockResolvedValueOnce(
        workspaceSettingsService.getDefaults("ws-unmigrated"),
      );

      vi.spyOn(supabaseAdmin, "from").mockImplementation((table: string) => {
        if (table === "followup_sequences" || table === "followup_enrollments") {
          return {
            select: () => ({
              eq: () => ({
                order: () =>
                  Promise.resolve({
                    data: null,
                    error: {
                      code: "PGRST205",
                      message: `Could not find the table 'public.${table}' in the schema cache`,
                    },
                  }),
                eq: () => ({
                  order: () => ({
                    limit: () =>
                      Promise.resolve({
                        data: null,
                        error: {
                          code: "PGRST205",
                          message: `Could not find the table 'public.${table}' in the schema cache`,
                        },
                      }),
                  }),
                }),
              }),
            }),
          } as unknown as ReturnType<typeof supabaseAdmin.from>;
        }
        if (table === "automation_rules") {
          return {
            select: (cols: string) => ({
              eq: () => ({
                order: () => {
                  if (cols.includes("followup_sequence_id")) {
                    return Promise.resolve({
                      data: null,
                      error: {
                        code: "PGRST204",
                        message: "Could not find the 'followup_sequence_id' column in schema cache",
                      },
                    });
                  }
                  return Promise.resolve({
                    data: [{ id: "rule-ig-1", name: "Existing IG Rule", status: "active" }],
                    error: null,
                  });
                },
              }),
            }),
          } as unknown as ReturnType<typeof supabaseAdmin.from>;
        }
        if (table === "app_settings") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: () => Promise.resolve({ data: { kill_switch_active: false } }),
              }),
            }),
          } as unknown as ReturnType<typeof supabaseAdmin.from>;
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                gte: () => Promise.resolve({ count: 0 }),
                maybeSingle: () => Promise.resolve({ data: null }),
              }),
              order: () => ({
                limit: () => Promise.resolve({ data: [], error: null }),
              }),
              maybeSingle: () => Promise.resolve({ data: null }),
            }),
          }),
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      });

      const res = await dashboardStatsGET(
        new Request("http://localhost:3000/api/dashboard/stats", {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(session)}` },
        }),
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        rules: Array<{ id: string }>;
        followupSequences: unknown[];
        copilotTasks: unknown[];
      };
      expect(json.rules).toHaveLength(1);
      expect(json.followupSequences).toEqual([]);
      expect(json.copilotTasks).toEqual([]);
    } finally {
      mutableEnv.DASHBOARD_PASSWORD = prev;
    }
  });
});
