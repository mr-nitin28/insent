/**
 * LinkedIn Webhook challenge-response and X-LI-Signature verification helpers.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";

/**
 * Computes LinkedIn's GET challengeResponse = lowerHex(HMAC-SHA256(challengeCode, clientSecret)).
 */
export function computeLinkedInChallengeResponse(
  challengeCode: string,
  secretOverride?: string,
): string {
  const secret = secretOverride ?? env.LINKEDIN_CLIENT_SECRET ?? "";
  if (!secret || !challengeCode) {
    throw new Error("Missing LinkedIn client secret or challengeCode");
  }
  return createHmac("sha256", secret).update(challengeCode, "utf8").digest("hex");
}

/**
 * Verifies X-LI-Signature = lowerHex(HMAC-SHA256("hmacsha256=" + rawBody, clientSecret))
 * using constant-time comparison.
 */
export function verifyLinkedInSignature(
  rawBody: string,
  signatureHeader: string | null,
  secretOverride?: string,
): boolean {
  const secret = secretOverride ?? env.LINKEDIN_CLIENT_SECRET;
  if (!secret || !signatureHeader) {
    return false;
  }

  const normalizedIncoming = signatureHeader
    .replace(/^hmacsha256=/i, "")
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalizedIncoming)) {
    return false;
  }

  const stringToSign = `hmacsha256=${rawBody}`;
  const expected = createHmac("sha256", secret).update(stringToSign, "utf8").digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const incomingBuf = Buffer.from(normalizedIncoming, "utf8");
  if (expectedBuf.length !== incomingBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, incomingBuf);
}
