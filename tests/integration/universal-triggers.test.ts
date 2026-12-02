import { describe, it, expect, vi, beforeEach } from "vitest";
import { instagramAdapter } from "@/channels/instagram/adapter";
import { metaClient } from "@/channels/instagram/meta-client";
import { workerPipeline } from "@/modules/worker/worker-pipeline";
import { runsService, type AutomationRunRow } from "@/modules/runs/runs.service";
import { accountsService } from "@/modules/accounts/accounts.service";
import { supabaseAdmin } from "@/lib/supabase";

describe("integration/universal-triggers", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes story_reply, dm, and live_comment webhooks while filtering out echoes", () => {
    const payload = {
      object: "instagram",
      entry: [
        {
          id: "17841400001",
          changes: [
            {
              field: "live_comments",
              value: {
                id: "live_c_1",
                text: "send guide",
                from: { id: "user_1", username: "live_viewer" },
                media: { id: "live_99" },
              },
            },
          ],
          messaging: [
            {
              sender: { id: "user_2", username: "story_fan" },
              recipient: { id: "17841400001" },
              timestamp: Date.now(),
              message: {
                mid: "mid_story_1",
                text: "LINK",
                reply_to: { story: { id: "story_555" } },
              },
            },
            {
              sender: { id: "user_3", username: "dm_user" },
              recipient: { id: "17841400001" },
              timestamp: Date.now(),
              message: { mid: "mid_dm_1", text: "pricing" },
            },
            {
              sender: { id: "17841400001" },
              recipient: { id: "user_3" },
              timestamp: Date.now(),
              message: { mid: "mid_echo_1", text: "bot reply", is_echo: true },
            },
          ],
        },
      ],
    };

    const events = instagramAdapter.normalize(payload);
    expect(events).toHaveLength(3);
    expect(events[0]?.triggerType).toBe("live_comment");
    expect(events[1]?.triggerType).toBe("story_reply");
    expect(events[1]?.postId).toBe("story_555");
    expect(events[2]?.triggerType).toBe("dm");
    expect(events[2]?.postId).toBe("dm_thread");
  });

  it("routes dm and story_reply sends via recipient.id with quick_replies", async () => {
    const sendSpy = vi
      .spyOn(metaClient, "sendMessage")
      .mockResolvedValueOnce({ message_id: "m_out_1" });

    const res = await instagramAdapter.send(
      {
        id: "acc-1",
        workspaceId: "ws-1",
        platform: "instagram",
        accountId: "17841400001",
        username: "creator",
        decryptedAccessToken: "token_xyz",
      },
      {
        channelId: "instagram",
        triggerType: "story_reply",
        accountId: "17841400001",
        commentId: "mid_story_1",
        commenterId: "user_2",
        commenterUsername: "story_fan",
        commentText: "LINK",
        postId: "story_555",
        timestamp: new Date(),
      },
      "Here is your story link!",
      { quickReplies: [{ title: "Get Guide", payload: "GET_GUIDE" }] },
    );

    expect(res).toEqual({ type: "sent", messageId: "m_out_1" });
    expect(sendSpy).toHaveBeenCalledWith(
      "17841400001",
      { id: "user_2" },
      "Here is your story link!",
      "token_xyz",
      [{ title: "Get Guide", payload: "GET_GUIDE" }],
    );
  });

  it("enforces follow-gate prompt with Quick Reply verification when commenter does not follow", async () => {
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
                    id: "acc-1",
                    platform: "instagram",
                    account_id: "17841400001",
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
                    id: "rule-fg",
                    status: "active",
                    destination_ref: "https://example.com/ebook",
                    message_template: "Here is your ebook: {link}",
                    public_reply_template: null,
                    follow_gate_enabled: true,
                    follow_gate_message: "Please follow @{account_username} to unlock!",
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
      id: "acc-1",
      workspaceId: "ws-1",
      platform: "instagram",
      accountId: "17841400001",
      username: "mybrand",
      decryptedAccessToken: "tok",
    });
    vi.spyOn(accountsService, "countSendsInLastHour").mockResolvedValue(0);
    vi.spyOn(runsService, "countRuleSendsToday").mockResolvedValue(0);
    vi.spyOn(instagramAdapter, "checkUserFollows").mockResolvedValueOnce(false);
    const sendSpy = vi
      .spyOn(instagramAdapter, "send")
      .mockResolvedValueOnce({ type: "sent", messageId: "m_fg_1" });
    vi.spyOn(runsService, "markRunOutcome").mockResolvedValueOnce();

    const run: AutomationRunRow = {
      id: "run-fg",
      workspace_id: "ws-1",
      account_id: "acc-1",
      rule_id: "rule-fg",
      trigger_type: "comment",
      comment_id: "c_1",
      commenter_id: "u_99",
      commenter_username: "prospect",
      comment_text: "ebook",
      post_id: "p_1",
      status: "sending",
      reason: null,
      attempts: 0,
      run_at: new Date().toISOString(),
      claimed_at: new Date().toISOString(),
      sent_at: null,
      message_id: null,
      created_at: new Date().toISOString(),
    };

    const outcome = await workerPipeline.processRun(run);
    expect(outcome).toBe("sent");
    expect(sendSpy).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      expect.stringContaining("Please follow @mybrand to unlock!"),
      expect.objectContaining({
        quickReplies: [{ title: "I'm Following ✅", payload: "VERIFY_FOLLOW:rule-fg" }],
      }),
    );
  });
});
