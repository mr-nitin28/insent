/**
 * Webhook signature and signed_request verification using constant-time comparison.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";

/**
 * Validates Meta's X-Hub-Signature-256 header against raw request bytes.
 */
export function verifyInstagramSignature(
  rawBody: string,
  signatureHeader: string | null,
  secretOverride?: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }

  const providedHash = signatureHeader.slice("sha256=".length).trim();
  const secret = secretOverride ?? env.INSTAGRAM_APP_SECRET;
  const expectedHash = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");

  const providedBuf = Buffer.from(providedHash, "hex");
  const expectedBuf = Buffer.from(expectedHash, "hex");

  if (providedBuf.length !== expectedBuf.length || providedBuf.length === 0) {
    return false;
  }

  return timingSafeEqual(providedBuf, expectedBuf);
}

export interface MetaSignedRequestPayload {
  readonly user_id?: string;
  readonly algorithm?: string;
  readonly issued_at?: number;
}

/**
 * Verifies Meta's Base64URL signed_request used by deauthorize and data-deletion callbacks.
 */
export function verifyMetaSignedRequest(
  signedRequest: string | null | undefined,
  secretOverride?: string,
): MetaSignedRequestPayload | null {
  if (!signedRequest || !signedRequest.includes(".")) {
    return null;
  }

  const [encodedSig, payload] = signedRequest.split(".", 2);
  if (!encodedSig || !payload) return null;

  const secret = secretOverride ?? env.INSTAGRAM_APP_SECRET;
  const expectedSig = createHmac("sha256", secret).update(payload).digest();
  const providedSig = Buffer.from(encodedSig, "base64url");

  if (providedSig.length !== expectedSig.length || providedSig.length === 0) {
    return null;
  }

  if (!timingSafeEqual(providedSig, expectedSig)) {
    return null;
  }

  try {
    const json = Buffer.from(payload, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as MetaSignedRequestPayload;
    if (parsed.algorithm && parsed.algorithm.toUpperCase() !== "HMAC-SHA256") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
