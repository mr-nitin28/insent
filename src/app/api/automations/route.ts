/**
 * Automation Rules API: Workspace-scoped rule listing and creation with early validation & shortcode resolution.
 */

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { isMissingSchemaError } from "@/lib/supabase-errors";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { automationsService } from "@/modules/automations/automations.service";
import { accountsService } from "@/modules/accounts/accounts.service";
import { metaClient } from "@/channels/instagram/meta-client";
import { auditService } from "@/modules/audit/audit.service";
import type { MatchMode } from "@/core/matching";
import type { ScopeType, TriggerType, MediaSnapshotItem, QuickReplyOption } from "@/core/rules";

export const runtime = "nodejs";

async function resolveShortcodesIfNeeded(accountId: string, mediaIds: string[]): Promise<string[]> {
  const hasShortcode = mediaIds.some((id) => !/^\d+$/.test(id));
  if (!hasShortcode) return mediaIds;

  try {
    const acc = await accountsService.findById(accountId);
    if (!acc) return mediaIds;
    const mediaRes = await metaClient.fetchUserMedia(acc.accountId, acc.decryptedAccessToken, 50);
    return mediaIds.map((id) => {
      if (/^\d+$/.test(id)) return id;
      const found = mediaRes.data.find((m) => m.permalink?.includes(id) || m.id === id);
      return found?.id ?? id;
    });
  } catch {
    return mediaIds;
  }
}

export async function GET(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    let rulesData: unknown[] = [];
    const { data, error } = await supabaseAdmin
      .from("automation_rules")
      .select(
        "id, workspace_id, account_id, name, priority, match_mode, keywords, exclude_keywords, catch_all, trigger_type, scope_type, target_media_ids, target_media_snapshot, post_scope, destination_ref, message_template, public_reply_template, quick_replies, follow_gate_enabled, follow_gate_message, delay_seconds, followup_sequence_id, channel_options, status, version, created_at",
      )
      .eq("workspace_id", session.workspaceId)
      .order("priority", { ascending: true });

    if (error) {
      if (isMissingSchemaError(error)) {
        const fb = await supabaseAdmin
          .from("automation_rules")
          .select(
            "id, workspace_id, account_id, name, priority, match_mode, keywords, post_scope, destination_ref, message_template, public_reply_template, status, version, created_at",
          )
          .eq("workspace_id", session.workspaceId)
          .order("priority", { ascending: true });
        if (fb.error) return NextResponse.json({ error: fb.error.message }, { status: 500 });
        rulesData = fb.data ?? [];
      } else {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
    } else {
      rulesData = data ?? [];
    }

    return NextResponse.json({ rules: rulesData });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const accountId = String(body.accountId ?? "");
    const name = String(body.name ?? "").trim();
    const destinationRef = String(body.destinationRef ?? "").trim();
    const messageTemplate = String(body.messageTemplate ?? "").trim();

    if (!accountId || !name || !destinationRef || !messageTemplate) {
      return NextResponse.json(
        { error: "accountId, name, destinationRef, and messageTemplate are required" },
        { status: 400 },
      );
    }

    const account = await accountsService.findById(accountId);
    if (!account || account.workspaceId !== session.workspaceId) {
      return NextResponse.json({ error: "Target account not found in workspace" }, { status: 404 });
    }

    const catchAll = Boolean(body.catchAll);
    const rawKeywords = body.keywords;
    const keywordList = Array.isArray(rawKeywords)
      ? rawKeywords
          .map(String)
          .map((k) => k.trim())
          .filter(Boolean)
      : rawKeywords
        ? String(rawKeywords)
            .split(",")
            .map((k) => k.trim())
            .filter(Boolean)
        : [];

    if (keywordList.length === 0 && !catchAll) {
      return NextResponse.json(
        { error: "At least one keyword is required unless Catch-All is enabled" },
        { status: 400 },
      );
    }

    const excludeKeywords = Array.isArray(body.excludeKeywords)
      ? body.excludeKeywords
          .map(String)
          .map((k) => k.trim())
          .filter(Boolean)
      : [];

    const rawMediaIds = Array.isArray(body.targetMediaIds)
      ? body.targetMediaIds.map(String).filter(Boolean)
      : body.postScope
        ? [String(body.postScope)]
        : [];
    const mediaIds =
      account.platform === "instagram"
        ? await resolveShortcodesIfNeeded(accountId, rawMediaIds)
        : rawMediaIds;

    await automationsService.validateDestination(destinationRef);

    const created = await automationsService.createRule({
      workspaceId: session.workspaceId,
      accountId,
      name,
      priority: Number(body.priority) || 1,
      matchMode: (body.matchMode as MatchMode) ?? "whole_word",
      keywords: keywordList,
      excludeKeywords,
      catchAll,
      triggerType: (body.triggerType as TriggerType) ?? "comment",
      scopeType: (body.scopeType as ScopeType) || (mediaIds.length > 0 ? "specific" : "all"),
      targetMediaIds: mediaIds,
      targetMediaSnapshot: Array.isArray(body.targetMediaSnapshot)
        ? (body.targetMediaSnapshot as MediaSnapshotItem[])
        : [],
      postScope: mediaIds[0] ?? (body.postScope ? String(body.postScope) : null),
      destinationRef,
      messageTemplate,
      publicReplyTemplate: body.publicReplyTemplate ? String(body.publicReplyTemplate) : null,
      quickReplies: Array.isArray(body.quickReplies)
        ? (body.quickReplies as QuickReplyOption[])
        : [],
      followGateEnabled: Boolean(body.followGateEnabled),
      followGateMessage: body.followGateMessage ? String(body.followGateMessage) : null,
      delaySeconds: Math.min(Math.max(Number(body.delaySeconds) || 0, 0), 3600),
      followupSequenceId: body.followupSequenceId ? String(body.followupSequenceId) : null,
      channelOptions:
        body.channelOptions && typeof body.channelOptions === "object"
          ? (body.channelOptions as Record<string, unknown>)
          : {},
      status: "active",
    });

    void auditService.record(session.workspaceId, "rule_created", session.actorId, {
      ruleId: created.id,
      name: created.name,
    });

    return NextResponse.json({ success: true, rule: created }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
