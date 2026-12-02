/**
 * Runtime Workspace Settings API Route for universal branding, shortlink host, and outbound webhooks.
 */

import { NextResponse } from "next/server";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { workspaceSettingsService } from "@/modules/settings/workspace-settings.service";
import { auditService } from "@/modules/audit/audit.service";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const settings = await workspaceSettingsService.getForWorkspace(session.workspaceId);
    return NextResponse.json({ settings });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const body = (await req.json()) as {
      brandName?: string;
      shortlinkBaseUrl?: string;
      disclosureText?: string;
      defaultHourlyCap?: number;
      defaultDailyCapPerRule?: number;
      retentionDays?: number;
      outboundWebhookUrl?: string | null;
      outboundWebhookSecret?: string | null;
    };

    const updated = await workspaceSettingsService.updateForWorkspace(session.workspaceId, {
      brandName: body.brandName?.trim(),
      shortlinkBaseUrl: body.shortlinkBaseUrl?.trim(),
      disclosureText: body.disclosureText?.trim(),
      defaultHourlyCap: body.defaultHourlyCap ? Number(body.defaultHourlyCap) : undefined,
      defaultDailyCapPerRule: body.defaultDailyCapPerRule
        ? Number(body.defaultDailyCapPerRule)
        : undefined,
      retentionDays: body.retentionDays ? Number(body.retentionDays) : undefined,
      outboundWebhookUrl:
        body.outboundWebhookUrl !== undefined ? body.outboundWebhookUrl?.trim() || null : undefined,
      outboundWebhookSecret:
        body.outboundWebhookSecret !== undefined
          ? body.outboundWebhookSecret?.trim() || null
          : undefined,
    });

    void auditService.record(session.workspaceId, "workspace_settings_updated", session.actorId, {
      brandName: updated.brandName,
    });

    return NextResponse.json({ success: true, settings: updated });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
