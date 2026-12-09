/**
 * Automation Rule by ID management (Workspace-scoped Toggle, Full Edit, and Delete).
 */

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { automationsService } from "@/modules/automations/automations.service";
import { auditService } from "@/modules/audit/audit.service";
import { validateRuleOverlap, type AutomationRule } from "@/core/rules";

export const runtime = "nodejs";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const { id } = await params;
    const body = (await req.json()) as Record<string, unknown>;

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from("automation_rules")
      .select("*")
      .eq("id", id)
      .eq("workspace_id", session.workspaceId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: "Automation rule not found" }, { status: 404 });
    }

    if (body.status && body.status !== "active" && body.status !== "paused") {
      return NextResponse.json({ error: "Status must be 'active' or 'paused'" }, { status: 400 });
    }

    if (typeof body.destinationRef === "string" && body.destinationRef.trim()) {
      await automationsService.validateDestination(body.destinationRef.trim());
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (body.status !== undefined) updatePayload.status = body.status;
    if (typeof body.name === "string") updatePayload.name = body.name.trim();
    if (body.priority !== undefined) updatePayload.priority = Number(body.priority) || 1;
    if (typeof body.matchMode === "string") updatePayload.match_mode = body.matchMode;
    if (Array.isArray(body.keywords)) {
      updatePayload.keywords = body.keywords
        .map(String)
        .map((k) => k.trim())
        .filter(Boolean);
    }
    if (Array.isArray(body.excludeKeywords)) {
      updatePayload.exclude_keywords = body.excludeKeywords
        .map(String)
        .map((k) => k.trim())
        .filter(Boolean);
    }
    if (body.catchAll !== undefined) updatePayload.catch_all = Boolean(body.catchAll);
    if (typeof body.triggerType === "string") updatePayload.trigger_type = body.triggerType;
    if (typeof body.scopeType === "string") updatePayload.scope_type = body.scopeType;
    if (Array.isArray(body.targetMediaIds)) {
      const ids = body.targetMediaIds.map(String).filter(Boolean);
      updatePayload.target_media_ids = ids;
      updatePayload.post_scope = ids[0] ?? null;
    }
    if (Array.isArray(body.targetMediaSnapshot)) {
      updatePayload.target_media_snapshot = body.targetMediaSnapshot;
    }
    if (typeof body.destinationRef === "string") {
      updatePayload.destination_ref = body.destinationRef.trim();
    }
    if (typeof body.messageTemplate === "string") {
      updatePayload.message_template = body.messageTemplate.trim();
    }
    if (body.publicReplyTemplate !== undefined) {
      updatePayload.public_reply_template = body.publicReplyTemplate
        ? String(body.publicReplyTemplate).trim()
        : null;
    }
    if (Array.isArray(body.quickReplies)) updatePayload.quick_replies = body.quickReplies;
    if (body.followGateEnabled !== undefined) {
      updatePayload.follow_gate_enabled = Boolean(body.followGateEnabled);
    }
    if (body.delaySeconds !== undefined) {
      updatePayload.delay_seconds = Math.min(Math.max(Number(body.delaySeconds) || 0, 0), 3600);
    }
    if (body.followupSequenceId !== undefined) {
      updatePayload.followup_sequence_id = body.followupSequenceId
        ? String(body.followupSequenceId)
        : null;
    }
    if (body.channelOptions && typeof body.channelOptions === "object") {
      updatePayload.channel_options = body.channelOptions;
    }

    const nextStatus = (updatePayload.status as "active" | "paused") ?? existing.status;
    if (nextStatus === "active") {
      const activeRules = await automationsService.getActiveRulesForAccount(existing.account_id);
      const candidate: AutomationRule = {
        id: existing.id,
        workspaceId: existing.workspace_id,
        accountId: existing.account_id,
        name: String(updatePayload.name ?? existing.name),
        priority: Number(updatePayload.priority ?? existing.priority),
        matchMode: (updatePayload.match_mode ?? existing.match_mode) as AutomationRule["matchMode"],
        keywords: (updatePayload.keywords as string[]) ?? existing.keywords,
        triggerType: (updatePayload.trigger_type ??
          existing.trigger_type ??
          "comment") as AutomationRule["triggerType"],
        scopeType: (updatePayload.scope_type ??
          existing.scope_type ??
          "all") as AutomationRule["scopeType"],
        targetMediaIds:
          (updatePayload.target_media_ids as string[]) ?? existing.target_media_ids ?? [],
        postScope: (updatePayload.post_scope as string | null) ?? existing.post_scope,
        destinationRef: String(updatePayload.destination_ref ?? existing.destination_ref),
        messageTemplate: String(updatePayload.message_template ?? existing.message_template),
        status: "active",
        version: existing.version,
      };
      validateRuleOverlap(candidate, activeRules);
    }

    const { data, error } = await supabaseAdmin
      .from("automation_rules")
      .update(updatePayload)
      .eq("id", id)
      .eq("workspace_id", session.workspaceId)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    automationsService.clearAccountCache(existing.account_id);
    return NextResponse.json({ success: true, rule: data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const { id } = await params;
    const { data: deleted, error } = await supabaseAdmin
      .from("automation_rules")
      .delete()
      .eq("id", id)
      .eq("workspace_id", session.workspaceId)
      .select("id, account_id")
      .maybeSingle();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!deleted) return NextResponse.json({ error: "Automation rule not found" }, { status: 404 });

    automationsService.clearAccountCache(deleted.account_id);
    void auditService.record(session.workspaceId, "rule_deleted", session.actorId, { ruleId: id });
    return NextResponse.json({ success: true, deleted: id });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
