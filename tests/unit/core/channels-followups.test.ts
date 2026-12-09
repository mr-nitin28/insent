import { describe, it, expect } from "vitest";
import { getChannelCapabilities } from "@/core/channel-capabilities";
import { evaluateDailyThrottle } from "@/core/throttle";
import {
  computeNextFollowupAt,
  shouldExecuteFollowupStep,
  transitionFollowupStatus,
} from "@/core/followups";
import { InvalidStateTransitionError } from "@/core/errors";

describe("core/channel-capabilities & followups", () => {
  it("exposes distinct capabilities and compliance limits for Instagram and LinkedIn", () => {
    const ig = getChannelCapabilities("instagram");
    const li = getChannelCapabilities("linkedin");

    expect(ig.maxReplyWindowSeconds).toBe(561600);
    expect(ig.piiRetentionHours).toBe(720);
    expect(ig.supportsSeparatePublicReply).toBe(true);

    expect(li.maxReplyWindowSeconds).toBeNull();
    expect(li.piiRetentionHours).toBe(24);
    expect(li.maxMessageLength).toBe(1250);
    expect(li.defaultHourlyCap).toBe(30);
    expect(li.defaultDailyCap).toBe(150);
    expect(li.supportsSeparatePublicReply).toBe(false);
    expect(li.supportsNestedThreadReply).toBe(true);
  });

  it("delays daily-capped LinkedIn sends until next UTC midnight reset", () => {
    const now = new Date("2026-12-07T18:30:00.000Z");
    const ok = evaluateDailyThrottle(149, 150, now);
    expect(ok.action).toBe("send_now");

    const blocked = evaluateDailyThrottle(150, 150, now);
    expect(blocked.action).toBe("delay");
    if (blocked.action === "delay") {
      expect(blocked.delayUntil.toISOString()).toBe("2026-12-08T00:00:05.000Z");
      expect(blocked.reason).toContain("daily UTC cap");
    }
  });

  it("enforces follow-up enrollment state machine transitions", () => {
    expect(transitionFollowupStatus("active", "processing")).toBe("processing");
    expect(transitionFollowupStatus("processing", "awaiting_operator")).toBe("awaiting_operator");
    expect(transitionFollowupStatus("awaiting_operator", "completed")).toBe("completed");
    expect(() => transitionFollowupStatus("completed", "active")).toThrow(
      InvalidStateTransitionError,
    );
    expect(() => transitionFollowupStatus("cancelled_clicked", "processing")).toThrow(
      InvalidStateTransitionError,
    );
  });

  it("evaluates stop-on-click, stop-on-conversion, and conditional follow-up steps", () => {
    const cancelOnClick = shouldExecuteFollowupStep(
      { conditionType: "if_no_click" },
      {
        linkClicked: true,
        prospectReplied: false,
        converted: false,
        stopOnLinkClick: true,
        stopOnReply: true,
        stopOnConversion: true,
      },
    );
    expect(cancelOnClick.shouldExecute).toBe(false);
    expect(cancelOnClick.cancelStatus).toBe("cancelled_clicked");

    const runIfNoClick = shouldExecuteFollowupStep(
      { conditionType: "if_no_click" },
      {
        linkClicked: false,
        prospectReplied: false,
        converted: false,
        stopOnLinkClick: true,
        stopOnReply: true,
        stopOnConversion: true,
      },
    );
    expect(runIfNoClick.shouldExecute).toBe(true);
  });

  it("adds deterministic +/-15% jitter for multi-minute follow-up delays", () => {
    const base = new Date("2026-12-07T10:00:00.000Z");
    const minJitter = computeNextFollowupAt(base, 100, 0); // -15% -> 85m
    const maxJitter = computeNextFollowupAt(base, 100, 1); // +15% -> 115m
    expect(minJitter.getTime() - base.getTime()).toBe(85 * 60 * 1000);
    expect(maxJitter.getTime() - base.getTime()).toBe(115 * 60 * 1000);
  });
});
