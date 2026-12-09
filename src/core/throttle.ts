/**
 * Pure core throttle decision engine (hourly rolling & daily UTC caps).
 */

export type ThrottleAction =
  | { readonly action: "send_now" }
  | {
      readonly action: "delay";
      readonly delayUntil: Date;
      readonly delaySeconds: number;
      readonly reason: string;
    };

/**
 * Evaluates whether an account is permitted to send now or must be throttled by hourly cap.
 */
export function evaluateThrottle(
  sendsInLastHour: number,
  hourlyCap: number,
  now = new Date(),
  backoffSeconds = 300,
): ThrottleAction {
  if (sendsInLastHour < hourlyCap) {
    return { action: "send_now" };
  }

  const delayUntil = new Date(now.getTime() + backoffSeconds * 1000);
  return {
    action: "delay",
    delayUntil,
    delaySeconds: backoffSeconds,
    reason: `Account reached hourly cap (${sendsInLastHour}/${hourlyCap} sends in the last hour)`,
  };
}

/**
 * Evaluates daily UTC-resetting quota (required for LinkedIn 00:00 UTC limits).
 */
export function evaluateDailyThrottle(
  sendsTodayUtc: number,
  dailyCap: number,
  now = new Date(),
): ThrottleAction {
  if (sendsTodayUtc < dailyCap) {
    return { action: "send_now" };
  }

  const nextUtcMidnight = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 5),
  );
  const delaySeconds = Math.max(60, Math.ceil((nextUtcMidnight.getTime() - now.getTime()) / 1000));
  return {
    action: "delay",
    delayUntil: nextUtcMidnight,
    delaySeconds,
    reason: `Account reached daily UTC cap (${sendsTodayUtc}/${dailyCap} sends today)`,
  };
}
