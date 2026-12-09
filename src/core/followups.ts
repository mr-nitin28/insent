/**
 * Pure core follow-up sequence finite state machine, condition evaluator, and jitter scheduler.
 */

import { InvalidStateTransitionError } from "./errors";

export type FollowupActionMode =
  "comment_reply" | "hitl_dm_copilot" | "outbound_webhook" | "partner_dm_api";

export type FollowupConditionType = "always" | "if_no_click" | "if_clicked" | "if_no_reply";

export type FollowupEnrollmentStatus =
  | "active"
  | "processing"
  | "awaiting_operator"
  | "completed"
  | "cancelled_clicked"
  | "cancelled_replied"
  | "cancelled_converted"
  | "cancelled_manual"
  | "expired_pii"
  | "failed";

const VALID_FOLLOWUP_TRANSITIONS: Record<
  FollowupEnrollmentStatus,
  readonly FollowupEnrollmentStatus[]
> = {
  active: [
    "processing",
    "cancelled_clicked",
    "cancelled_replied",
    "cancelled_converted",
    "cancelled_manual",
    "expired_pii",
  ],
  processing: [
    "active",
    "awaiting_operator",
    "completed",
    "cancelled_clicked",
    "cancelled_replied",
    "cancelled_converted",
    "expired_pii",
    "failed",
  ],
  awaiting_operator: [
    "active",
    "completed",
    "cancelled_clicked",
    "cancelled_replied",
    "cancelled_converted",
    "cancelled_manual",
    "expired_pii",
  ],
  completed: [],
  cancelled_clicked: [],
  cancelled_replied: [],
  cancelled_converted: [],
  cancelled_manual: [],
  expired_pii: [],
  failed: [],
};

export function transitionFollowupStatus(
  current: FollowupEnrollmentStatus,
  target: FollowupEnrollmentStatus,
): FollowupEnrollmentStatus {
  if (current === target) return current;
  if (!VALID_FOLLOWUP_TRANSITIONS[current].includes(target)) {
    throw new InvalidStateTransitionError(current, target);
  }
  return target;
}

export interface FollowupStepSpec {
  readonly stepOrder: number;
  readonly actionMode: FollowupActionMode;
  readonly delayMinutes: number;
  readonly conditionType: FollowupConditionType;
  readonly messageTemplate: string;
}

export interface FollowupSignals {
  readonly linkClicked: boolean;
  readonly prospectReplied: boolean;
  readonly converted: boolean;
  readonly stopOnLinkClick: boolean;
  readonly stopOnReply: boolean;
  readonly stopOnConversion: boolean;
}

export interface StepEvaluation {
  readonly shouldExecute: boolean;
  readonly cancelStatus?: FollowupEnrollmentStatus;
  readonly skipStep?: boolean;
  readonly reason: string;
}

export function shouldExecuteFollowupStep(
  step: Pick<FollowupStepSpec, "conditionType">,
  signals: FollowupSignals,
): StepEvaluation {
  if (signals.converted && signals.stopOnConversion) {
    return {
      shouldExecute: false,
      cancelStatus: "cancelled_converted",
      reason: "Prospect converted; follow-up sequence cancelled",
    };
  }
  if (signals.linkClicked && signals.stopOnLinkClick) {
    return {
      shouldExecute: false,
      cancelStatus: "cancelled_clicked",
      reason: "Prospect clicked tracked link; follow-up sequence cancelled",
    };
  }
  if (signals.prospectReplied && signals.stopOnReply) {
    return {
      shouldExecute: false,
      cancelStatus: "cancelled_replied",
      reason: "Prospect replied in thread; follow-up sequence cancelled",
    };
  }

  switch (step.conditionType) {
    case "always":
      return { shouldExecute: true, reason: "Unconditional follow-up step" };
    case "if_no_click":
      return signals.linkClicked
        ? {
            shouldExecute: false,
            skipStep: true,
            reason: "Skipped because tracked link was clicked",
          }
        : { shouldExecute: true, reason: "Link not clicked yet; executing follow-up" };
    case "if_clicked":
      return signals.linkClicked
        ? { shouldExecute: true, reason: "Link clicked; executing post-click follow-up" }
        : { shouldExecute: false, skipStep: true, reason: "Skipped because link not clicked" };
    case "if_no_reply":
      return signals.prospectReplied
        ? { shouldExecute: false, skipStep: true, reason: "Skipped because prospect replied" }
        : { shouldExecute: true, reason: "No reply yet; executing follow-up" };
  }
}

/**
 * Schedules the next follow-up timestamp with +/-15% deterministic jitter for delays >= 5 mins.
 */
export function computeNextFollowupAt(
  fromDate: Date,
  delayMinutes: number,
  jitterSeed = 0.5,
): Date {
  if (delayMinutes <= 0) return new Date(fromDate.getTime());
  const baseMs = delayMinutes * 60 * 1000;
  if (delayMinutes < 5) {
    return new Date(fromDate.getTime() + baseMs);
  }
  const jitterFactor = (jitterSeed * 2 - 1) * 0.15;
  return new Date(fromDate.getTime() + Math.round(baseMs * (1 + jitterFactor)));
}
