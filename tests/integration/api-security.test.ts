import { describe, it, expect, vi, beforeEach } from "vitest";
import { env } from "@/config/env";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { GET as dashboardGET } from "@/app/api/dashboard/stats/route";
import { POST as drainPOST } from "@/app/api/worker/drain/route";
import { POST as conversionsPOST } from "@/app/api/conversions/route";
import { GET as cronGET } from "@/app/api/cron/route";
import { linksService } from "@/modules/links/links.service";

describe("integration/api-security", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks unauthenticated requests to dashboard & worker drain when auth is enforced", async () => {
    const mutableEnv = env as { DASHBOARD_PASSWORD?: string };
    const prev = mutableEnv.DASHBOARD_PASSWORD;
    mutableEnv.DASHBOARD_PASSWORD = "super_secret_password";

    try {
      const statsRes = await dashboardGET(new Request("http://localhost:3000/api/dashboard/stats"));
      expect(statsRes.status).toBe(401);

      const drainRes = await drainPOST(
        new Request("http://localhost:3000/api/worker/drain", { method: "POST" }),
      );
      expect(drainRes.status).toBe(401);
    } finally {
      mutableEnv.DASHBOARD_PASSWORD = prev;
    }
  });

  it("permits requests authenticated via signed session cookie", async () => {
    const mutableEnv = env as { DASHBOARD_PASSWORD?: string };
    const prev = mutableEnv.DASHBOARD_PASSWORD;
    mutableEnv.DASHBOARD_PASSWORD = "super_secret_password";

    vi.spyOn(linksService, "recordConversion").mockResolvedValueOnce({
      id: "conv-1",
      workspaceId: "ws-auth-1",
    });

    try {
      const token = createSessionToken("ws-auth-1", "operator");
      const req = new Request("http://localhost:3000/api/conversions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
        },
        body: JSON.stringify({
          slug: "abc123",
          eventName: "purchase",
          value: 99,
          currency: "USD",
        }),
      });

      const res = await conversionsPOST(req);
      expect(res.status).toBe(201);
      expect(linksService.recordConversion).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: "ws-auth-1",
          slug: "abc123",
          eventName: "purchase",
          value: 99,
        }),
      );
    } finally {
      mutableEnv.DASHBOARD_PASSWORD = prev;
    }
  });

  it("rejects cron invocation without valid Bearer or x-cron-secret header", async () => {
    const res = await cronGET(new Request("http://localhost:3000/api/cron?secret=wrong"));
    expect(res.status).toBe(401);
  });

  it("accepts cron invocation with Vercel CRON_SECRET Bearer header", async () => {
    const mutableEnv = env as { CRON_SECRET?: string };
    const prev = mutableEnv.CRON_SECRET;
    mutableEnv.CRON_SECRET = "vercel_cron_secret_1234";

    try {
      const { verifyCronSecret } = await import("@/lib/auth");
      const okReq = new Request("http://localhost:3000/api/cron", {
        headers: { authorization: "Bearer vercel_cron_secret_1234" },
      });
      expect(verifyCronSecret(okReq)).toBe(true);
    } finally {
      mutableEnv.CRON_SECRET = prev;
    }
  });
});
