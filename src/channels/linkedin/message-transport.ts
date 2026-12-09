/**
 * Pluggable LinkedIn DM Follow-Up Transport Strategy.
 * Enforces LinkedIn User Agreement Section 8.2:
 * - Default mode ('hitl_dm_copilot') renders personalized drafts for 1-click human dispatch.
 * - 'official_partner_api' requires explicit approved LinkedIn Partner Messaging configuration.
 */

import type { AccountCredentials } from "../types";
import type { LinkedInMessagingMode } from "./types";

export interface FollowupDraftPayload {
  readonly enrollmentId: string;
  readonly prospectUrn: string | null;
  readonly prospectHandle: string | null;
  readonly postUrn: string;
  readonly rootCommentUrn: string;
  readonly renderedText: string;
  readonly trackedLinkUrl?: string;
}

export interface TransportDispatchResult {
  readonly mode: LinkedInMessagingMode;
  readonly status: "awaiting_operator" | "sent" | "failed";
  readonly externalMessageId?: string;
  readonly reason: string;
}

export interface LinkedInMessageTransport {
  readonly mode: LinkedInMessagingMode;
  dispatchFollowup(
    account: AccountCredentials,
    payload: FollowupDraftPayload,
  ): Promise<TransportDispatchResult>;
}

export class HitlCopilotTransport implements LinkedInMessageTransport {
  public readonly mode: LinkedInMessagingMode = "hitl_dm_copilot";

  async dispatchFollowup(): Promise<TransportDispatchResult> {
    return {
      mode: this.mode,
      status: "awaiting_operator",
      reason: "Draft prepared for 1-click LinkedIn Copilot human dispatch (Section 8.2 compliant)",
    };
  }
}

export class PartnerApiTransport implements LinkedInMessageTransport {
  public readonly mode: LinkedInMessagingMode = "official_partner_api";

  async dispatchFollowup(account: AccountCredentials): Promise<TransportDispatchResult> {
    const partnerEnabled = Boolean(account.accountMetadata?.partnerMessagingApproved);
    if (!partnerEnabled) {
      return {
        mode: this.mode,
        status: "failed",
        reason:
          "Official LinkedIn Partner Messaging API is not approved for this account; switch step to hitl_dm_copilot or comment_reply.",
      };
    }
    return {
      mode: this.mode,
      status: "failed",
      reason:
        "Official Partner Messaging endpoint adapter is awaiting partner endpoint provisioning",
    };
  }
}

export function resolveLinkedInMessageTransport(
  mode: LinkedInMessagingMode = "hitl_dm_copilot",
): LinkedInMessageTransport {
  if (mode === "official_partner_api") {
    return new PartnerApiTransport();
  }
  return new HitlCopilotTransport();
}
