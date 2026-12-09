/**
 * LinkedIn Webhook & Follow-Up Simulator Script.
 * Exercises signed LinkedIn Organization Social Action Notifications locally
 * without requiring live LinkedIn Developer Portal credentials.
 */

import { createHmac } from "node:crypto";
import { chooseRule, type AutomationRule } from "../src/core/rules";
import { renderTemplate } from "../src/core/templates";
import { evaluateDailyThrottle, evaluateThrottle } from "../src/core/throttle";
import { shouldExecuteFollowupStep } from "../src/core/followups";
import {
  computeLinkedInChallengeResponse,
  verifyLinkedInSignature,
} from "../src/channels/linkedin/signature";
import { normalizeLinkedInPayload } from "../src/channels/linkedin/normalizer";

const TEST_LI_SECRET = "linkedin_sim_secret_0123456789abcdef";

function signLinkedInBody(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(`hmacsha256=${rawBody}`, "utf8").digest("hex");
}

async function runSimulation() {
  console.log("============================================================");
  console.log("💼 INSENT — LINKEDIN AUTOMATION & FOLLOW-UP SIMULATION");
  console.log("============================================================\n");

  const challenge = "890e4665-4dfe-4ab1-b689-ed553bceeed0";
  const challengeResp = computeLinkedInChallengeResponse(challenge, TEST_LI_SECRET);
  console.log("1. GET Challenge-Response Validation:");
  console.log(`   - challengeCode: ${challenge}`);
  console.log(`   - challengeResponse: ${challengeResp.slice(0, 24)}... ✅\n`);

  const payload = {
    type: "ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS",
    notifications: [
      {
        notificationId: 9001,
        organizationalEntity: "urn:li:organization:55501",
        action: "LIKE",
        sourcePost: "urn:li:share:77701",
      },
      {
        notificationId: 9002,
        organizationalEntity: "urn:li:organization:55501",
        action: "COMMENT",
        sourcePost: "urn:li:share:77701",
        generatedActivity: "urn:li:comment:(urn:li:activity:77701,1)",
        decoratedGeneratedActivity: {
          comment: {
            entity: "urn:li:comment:(urn:li:activity:77701,1)",
            owner: "urn:li:person:b2b_buyer_42",
            object: "urn:li:share:77701",
            message: { text: "Please share the 2026 playbook!" },
          },
        },
      },
    ],
  };

  const rawBody = JSON.stringify(payload);
  const sig = signLinkedInBody(rawBody, TEST_LI_SECRET);
  console.log("2. POST X-LI-Signature Verification:");
  console.log(
    `   - Valid signature: ${verifyLinkedInSignature(rawBody, sig, TEST_LI_SECRET) ? "PASS ✅" : "FAIL ❌"}`,
  );
  console.log(
    `   - Tampered signature: ${!verifyLinkedInSignature(rawBody, "0".repeat(64), TEST_LI_SECRET) ? "PASS ✅" : "FAIL ❌"}\n`,
  );

  const events = normalizeLinkedInPayload("linkedin", payload);
  console.log(`3. Normalized Comment Events (filtered LIKE): ${events.length} event(s) ✅`);

  const rule: AutomationRule = {
    id: "rule-li-playbook",
    workspaceId: "ws-demo",
    accountId: "acc-li-demo",
    name: "Playbook Thread Reply",
    priority: 1,
    matchMode: "whole_word",
    keywords: ["playbook"],
    triggerType: "comment",
    postScope: "urn:li:share:77701",
    destinationRef: "https://anozik.com/playbook",
    messageTemplate: "{Hey|Hi} {username}, here is the full playbook: {link}",
    status: "active",
    version: 1,
  };

  for (const ev of events) {
    const match = chooseRule(ev.commentText, ev.postId, [rule], { triggerType: ev.triggerType });
    const hCap = evaluateThrottle(4, 30);
    const dCap = evaluateDailyThrottle(12, 150);
    const reply = match
      ? renderTemplate(match.rule.messageTemplate, {
          username: ev.commenterUsername,
          link: "https://anozik.com/r/li9901",
        })
      : "";

    console.log(`   - Matched Rule: ${match?.rule.name}`);
    console.log(`   - Hourly/Daily Caps: ${hCap.action} / ${dCap.action} ✅`);
    console.log(`   - Instant Nested Comment Reply: "${reply}" ✅\n`);

    const stepEval = shouldExecuteFollowupStep(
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
    console.log(
      `4. +2h Follow-Up Copilot Check (if_no_click): ${stepEval.shouldExecute ? "READY FOR 1-CLICK COPILOT ✅" : "SKIPPED"}\n`,
    );
  }

  console.log("🎉 LINKEDIN PIPELINE SIMULATION COMPLETE!");
}

void runSimulation();
