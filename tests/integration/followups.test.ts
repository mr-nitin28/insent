import { describe, it, expect, vi, beforeEach } from "vitest";
import { copilotService } from "@/modules/followups/copilot.service";
import { followupsService } from "@/modules/followups/followups.service";
import { retentionService } from "@/modules/retention/retention.service";
import { supabaseAdmin } from "@/lib/supabase";

describe("integration/followups & linkedin-retention", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("completes Copilot task atomically and schedules next sequence step", async () => {
    const updateMaybeSingle = vi.fn().mockResolvedValue({ data: { id: "enr-1" }, error: null });
    const updateSelect = vi.fn().mockReturnValue({ maybeSingle: updateMaybeSingle });
    const updateEqStatus = vi.fn().mockReturnValue({ select: updateSelect });
    const updateEqId = vi.fn().mockReturnValue({ eq: updateEqStatus });
    const updateSpy = vi.fn().mockReturnValue({ eq: updateEqId });
    const deliveryInsertSpy = vi.fn().mockResolvedValue({ error: null });

    vi.spyOn(supabaseAdmin, "from").mockImplementation((table: string) => {
      if (table === "followup_enrollments") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      id: "enr-1",
                      workspace_id: "ws-1",
                      sequence_id: "seq-1",
                      current_step_order: 1,
                      status: "awaiting_operator",
                      prospect_handle: "alex_b2b",
                      post_urn: "urn:li:share:123",
                    },
                    error: null,
                  }),
              }),
            }),
          }),
          update: updateSpy,
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "followup_deliveries") {
        return { insert: deliveryInsertSpy } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "followup_steps") {
        return {
          select: () => ({
            eq: () => ({
              gt: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: () =>
                      Promise.resolve({ data: { step_order: 2, delay_minutes: 1440 } }),
                  }),
                }),
              }),
            }),
          }),
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      return {} as unknown as ReturnType<typeof supabaseAdmin.from>;
    });

    const res = await copilotService.completeCopilotTask("ws-1", "enr-1", "sent_manually");
    expect(res.status).toBe("active");
    expect(updateEqStatus).toHaveBeenCalledWith("status", "awaiting_operator");
    expect(deliveryInsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ status: "sent", action_mode: "hitl_dm_copilot" }),
    );
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ status: "active", current_step_order: 2 }),
    );
  });

  it("prevents duplicate completion when concurrent Copilot request already claimed task", async () => {
    const updateMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const updateSelect = vi.fn().mockReturnValue({ maybeSingle: updateMaybeSingle });
    const updateEqStatus = vi.fn().mockReturnValue({ select: updateSelect });
    const updateEqId = vi.fn().mockReturnValue({ eq: updateEqStatus });

    vi.spyOn(supabaseAdmin, "from").mockImplementation((table: string) => {
      if (table === "followup_enrollments") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      id: "enr-1",
                      workspace_id: "ws-1",
                      sequence_id: "seq-1",
                      current_step_order: 1,
                      status: "awaiting_operator",
                    },
                    error: null,
                  }),
              }),
            }),
          }),
          update: () => ({ eq: updateEqId }),
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      if (table === "followup_steps") {
        return {
          select: () => ({
            eq: () => ({
              gt: () => ({
                order: () => ({
                  limit: () => ({ maybeSingle: () => Promise.resolve({ data: null }) }),
                }),
              }),
            }),
          }),
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      return {} as unknown as ReturnType<typeof supabaseAdmin.from>;
    });

    await expect(
      copilotService.completeCopilotTask("ws-1", "enr-1", "sent_manually"),
    ).rejects.toThrow("already processed");
  });

  it("cancels active follow-ups automatically when prospect clicks tracked link", async () => {
    const updateEqSpy = vi.fn().mockResolvedValue({ error: null });
    const updateSpy = vi.fn().mockReturnValue({ eq: updateEqSpy });

    vi.spyOn(supabaseAdmin, "from").mockImplementation((table: string) => {
      if (table === "followup_enrollments") {
        return {
          select: () => ({
            eq: () => ({
              in: () =>
                Promise.resolve({
                  data: [{ id: "enr-9", followup_sequences: { stop_on_link_click: true } }],
                }),
            }),
          }),
          update: updateSpy,
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      return {} as unknown as ReturnType<typeof supabaseAdmin.from>;
    });

    await followupsService.handleLinkClicked("link-123");
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ status: "cancelled_clicked" }),
    );
    expect(updateEqSpy).toHaveBeenCalledWith("id", "enr-9");
  });

  it("respects stop_on_reply flag when prospect replies in comment thread", async () => {
    const updateEqSpy = vi.fn().mockResolvedValue({ error: null });
    const updateSpy = vi.fn().mockReturnValue({ eq: updateEqSpy });

    vi.spyOn(supabaseAdmin, "from").mockImplementation((table: string) => {
      if (table === "followup_enrollments") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: () =>
                  Promise.resolve({
                    data: [
                      { id: "enr-stop", followup_sequences: { stop_on_reply: true } },
                      { id: "enr-keep", followup_sequences: { stop_on_reply: false } },
                    ],
                  }),
              }),
            }),
          }),
          update: updateSpy,
        } as unknown as ReturnType<typeof supabaseAdmin.from>;
      }
      return {} as unknown as ReturnType<typeof supabaseAdmin.from>;
    });

    await followupsService.handleProspectReplied("acc-li-1", "urn:li:comment:(activity:1,1)");
    expect(updateEqSpy).toHaveBeenCalledTimes(1);
    expect(updateEqSpy).toHaveBeenCalledWith("id", "enr-stop");
  });

  it("executes 24-hour LinkedIn PII scrub alongside 30-day Instagram retention", async () => {
    const mockSelect = vi.fn().mockResolvedValue({ data: [{ id: "r-li-1" }], error: null });
    const mockNot = vi.fn().mockReturnValue({ select: mockSelect });
    const mockLt = vi.fn().mockReturnValue({ not: mockNot });
    const mockEq = vi.fn().mockReturnValue({ lt: mockLt });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq, lt: mockLt });

    vi.spyOn(supabaseAdmin, "from").mockImplementation(() => {
      return { update: mockUpdate } as unknown as ReturnType<typeof supabaseAdmin.from>;
    });

    const purged = await retentionService.purgeExpiredCommentData(30);
    expect(purged).toBe(3);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ commenter_username: "[redacted]", actor_urn: null }),
    );
  });
});
