/**
 * Workspace session authentication and signed cookie helpers.
 * Enforces authentication whenever DASHBOARD_PASSWORD is set or in production.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { env } from "@/config/env";
import { getOrCreateDefaultWorkspace } from "./workspace";

export const SESSION_COOKIE_NAME = "insent_session";
export const OAUTH_STATE_COOKIE_NAME = "ig_oauth_state";

export interface SessionContext {
  readonly workspaceId: string;
  readonly actorId: string;
}

interface SignedTokenPayload {
  readonly workspaceId: string;
  readonly actorId: string;
  readonly exp: number;
}

export function isAuthEnforced(): boolean {
  return Boolean(env.DASHBOARD_PASSWORD) || env.NODE_ENV === "production";
}

function getSigningKey(): string {
  return `${env.TOKEN_ENCRYPTION_KEY}:${env.INTERNAL_CRON_SECRET}`;
}

export function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length || bufA.length === 0) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function verifyOperatorPasscode(passcode: string): boolean {
  const expected = env.DASHBOARD_PASSWORD ?? env.INTERNAL_CRON_SECRET;
  return safeCompareStrings(passcode, expected);
}

export function signPayload(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSigningKey()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySignedPayload<T>(token: string | null | undefined): T | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, providedSig] = token.split(".");
  if (!encoded || !providedSig) return null;

  const expectedSig = createHmac("sha256", getSigningKey()).update(encoded).digest("base64url");
  if (!safeCompareStrings(providedSig, expectedSig)) return null;

  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function createSessionToken(workspaceId: string, actorId = "operator"): string {
  const payload: SignedTokenPayload = {
    workspaceId,
    actorId,
    exp: Date.now() + 7 * 24 * 3600 * 1000,
  };
  return signPayload(payload);
}

export function parseCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export async function resolveWorkspaceSession(req: Request): Promise<SessionContext | null> {
  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    if (verifyOperatorPasscode(token)) {
      const workspaceId = await getOrCreateDefaultWorkspace();
      return { workspaceId, actorId: "api_bearer" };
    }
  }

  const cookieToken = parseCookieValue(req.headers.get("cookie"), SESSION_COOKIE_NAME);
  const decoded = verifySignedPayload<SignedTokenPayload>(cookieToken);
  if (decoded && decoded.exp > Date.now() && decoded.workspaceId) {
    return { workspaceId: decoded.workspaceId, actorId: decoded.actorId };
  }

  if (!isAuthEnforced()) {
    const workspaceId = await getOrCreateDefaultWorkspace();
    return { workspaceId, actorId: "local_dev_operator" };
  }

  return null;
}

export function unauthorizedResponse(): NextResponse {
  return NextResponse.json({ error: "Authentication required" }, { status: 401 });
}

export function verifyCronSecret(req: Request): boolean {
  const authHeader = req.headers.get("authorization");
  const bearer = authHeader?.replace(/^Bearer\s+/i, "").trim();
  const headerSecret = req.headers.get("x-cron-secret")?.trim();
  const provided = bearer || headerSecret || "";
  if (safeCompareStrings(provided, env.INTERNAL_CRON_SECRET)) {
    return true;
  }
  if (env.CRON_SECRET && safeCompareStrings(provided, env.CRON_SECRET)) {
    return true;
  }
  return false;
}
