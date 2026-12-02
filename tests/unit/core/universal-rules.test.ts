import { describe, it, expect } from "vitest";
import {
  chooseRule,
  validateRuleOverlap,
  isRuleApplicableToPost,
  type AutomationRule,
} from "@/core/rules";
import { previewTemplate } from "@/core/templates";

describe("core/universal-rules", () => {
  const baseRule: AutomationRule = {
    id: "rule-base",
    workspaceId: "ws-1",
    accountId: "acc-1",
    name: "Base Rule",
    priority: 5,
    matchMode: "whole_word",
    keywords: ["price"],
    triggerType: "comment",
    postScope: null,
    scopeType: "all",
    destinationRef: "https://example.com/offer",
    messageTemplate: "{Hey|Hi} @{username}: {link}",
    status: "active",
    version: 1,
  };

  it("isolates triggers so identical keywords across comment, dm, and story_reply do not collide", () => {
    const commentRule: AutomationRule = { ...baseRule, id: "r-comment", triggerType: "comment" };
    const dmRule: AutomationRule = { ...baseRule, id: "r-dm", triggerType: "dm" };
    const storyRule: AutomationRule = { ...baseRule, id: "r-story", triggerType: "story_reply" };

    expect(() => validateRuleOverlap(dmRule, [commentRule])).not.toThrow();
    expect(() => validateRuleOverlap(storyRule, [commentRule, dmRule])).not.toThrow();
  });

  it("skips rule when an exclude keyword is present in inbound text", () => {
    const ruleWithExclusions: AutomationRule = {
      ...baseRule,
      keywords: ["price"],
      excludeKeywords: ["scam", "spam"],
    };

    expect(chooseRule("what is the price?", "post-1", [ruleWithExclusions])).not.toBeNull();
    expect(chooseRule("is this price a scam?", "post-1", [ruleWithExclusions])).toBeNull();
  });

  it("uses catchAll only as a fallback after explicit keyword rules", () => {
    const catchAllRule: AutomationRule = {
      ...baseRule,
      id: "rule-catchall",
      priority: 1,
      keywords: [],
      catchAll: true,
      triggerType: "dm",
    };
    const explicitRule: AutomationRule = {
      ...baseRule,
      id: "rule-explicit",
      priority: 10,
      keywords: ["vip"],
      triggerType: "dm",
    };

    const explicitWin = chooseRule(
      "tell me about vip access",
      "dm_thread",
      [catchAllRule, explicitRule],
      { triggerType: "dm" },
    );
    expect(explicitWin?.rule.id).toBe("rule-explicit");

    const fallbackWin = chooseRule("hello there!", "dm_thread", [catchAllRule, explicitRule], {
      triggerType: "dm",
    });
    expect(fallbackWin?.rule.id).toBe("rule-catchall");
    expect(fallbackWin?.matchedKeyword).toBe("*");
  });

  it("prevents next_post rules from latching onto posts published before rule creation", () => {
    const nextPostRule: AutomationRule = {
      ...baseRule,
      id: "rule-next",
      scopeType: "next_post",
      createdAt: "2026-12-01T12:00:00.000Z",
    };

    const olderMediaTime = new Date("2026-11-30T12:00:00.000Z");
    const newerMediaTime = new Date("2026-12-01T12:05:00.000Z");

    expect(
      isRuleApplicableToPost(nextPostRule, "old_post", {
        triggerType: "comment",
        mediaTimestamp: olderMediaTime,
      }),
    ).toBe(false);

    expect(
      isRuleApplicableToPost(nextPostRule, "new_post", {
        triggerType: "comment",
        mediaTimestamp: newerMediaTime,
      }),
    ).toBe(true);
  });

  it("renders deterministic spintax preview and enforces character budget", () => {
    const preview = previewTemplate(
      "{Hey|Hello} @{username}! Grab it here: {link}",
      { username: "alex", link: "https://auto.test/r/123" },
      "Automated message",
      1000,
    );

    expect(preview.error).toBeNull();
    expect(preview.rendered).toContain("Hey @alex! Grab it here: https://auto.test/r/123");
    expect(preview.rendered).toContain("Automated message");
  });
});
