/**
 * Dashboard Telemetry & Stats API Endpoint.
 */

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { isMissingSchemaError } from "@/lib/supabase-errors";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { workspaceSettingsService } from "@/modules/settings/workspace-settings.service";
import { followupsService } from "@/modules/followups/followups.service";
import { copilotService } from "@/modules/followups/copilot.service";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const workspaceId = session.workspaceId;
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);

    const [
      { count: pendingCount },
      { count: sendingCount },
      { count: sentTodayCount },
      { count: failedCount },
      { count: unknownCount },
      { count: totalCount },
      { data: accounts },
      rulesRes,
      { data: recentRuns },
      { data: settings },
      { data: links },
      { data: conversions },
      workspaceSettings,
      followupSequences,
      copilotTasks,
    ] = await Promise.all([
      supabaseAdmin
        .from("automation_runs")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", workspaceId)
        .eq("status", "pending"),
      supabaseAdmin
        .from("automation_runs")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", workspaceId)
        .eq("status", "sending"),
      supabaseAdmin
        .from("automation_runs")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", workspaceId)
        .eq("status", "sent")
        .gte("sent_at", startOfToday.toISOString()),
      supabaseAdmin
        .from("automation_runs")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", workspaceId)
        .eq("status", "failed"),
      supabaseAdmin
        .from("automation_runs")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", workspaceId)
        .eq("status", "unknown_delivery"),
      supabaseAdmin
        .from("automation_runs")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", workspaceId),
      supabaseAdmin
        .from("social_accounts")
        .select(
          "id, platform, account_id, username, name, profile_picture_url, status, hourly_cap, created_at",
        )
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("automation_rules")
        .select(
          "id, account_id, name, priority, match_mode, keywords, exclude_keywords, catch_all, trigger_type, scope_type, target_media_ids, target_media_snapshot, post_scope, destination_ref, message_template, public_reply_template, quick_replies, follow_gate_enabled, follow_gate_message, delay_seconds, followup_sequence_id, channel_options, status, created_at",
        )
        .eq("workspace_id", workspaceId)
        .order("priority", { ascending: true }),
      supabaseAdmin
        .from("automation_runs")
        .select(
          "id, rule_id, comment_id, commenter_username, comment_text, status, reason, attempts, created_at, sent_at",
        )
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false })
        .limit(25),
      supabaseAdmin
        .from("app_settings")
        .select("kill_switch_active")
        .eq("workspace_id", workspaceId)
        .maybeSingle(),
      supabaseAdmin
        .from("tracked_links")
        .select("id, slug, destination_url, click_count, created_at")
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: false })
        .limit(20),
      supabaseAdmin.from("conversions").select("id, value").eq("workspace_id", workspaceId),
      workspaceSettingsService.getForWorkspace(workspaceId),
      followupsService.listSequences(workspaceId),
      copilotService.listCopilotQueue(workspaceId),
    ]);

    let rules: unknown[] = rulesRes.data ?? [];
    if (isMissingSchemaError(rulesRes.error)) {
      const fbV2 = await supabaseAdmin
        .from("automation_rules")
        .select(
          "id, account_id, name, priority, match_mode, keywords, exclude_keywords, catch_all, trigger_type, scope_type, target_media_ids, target_media_snapshot, post_scope, destination_ref, message_template, public_reply_template, quick_replies, follow_gate_enabled, follow_gate_message, delay_seconds, status, created_at",
        )
        .eq("workspace_id", workspaceId)
        .order("priority", { ascending: true });

      if (isMissingSchemaError(fbV2.error)) {
        const fbBase = await supabaseAdmin
          .from("automation_rules")
          .select(
            "id, account_id, name, priority, match_mode, keywords, post_scope, destination_ref, message_template, public_reply_template, status, created_at",
          )
          .eq("workspace_id", workspaceId)
          .order("priority", { ascending: true });
        rules = fbBase.data ?? [];
      } else {
        rules = fbV2.data ?? [];
      }
    }

    const conversionRows = (conversions ?? []) as Array<{ id: string; value: number | null }>;
    const conversionsRevenue = conversionRows.reduce((sum, c) => sum + Number(c.value ?? 0), 0);

    return NextResponse.json({
      stats: {
        pending: pendingCount ?? 0,
        sending: sendingCount ?? 0,
        sentToday: sentTodayCount ?? 0,
        failed: failedCount ?? 0,
        unknownDelivery: unknownCount ?? 0,
        total: totalCount ?? 0,
        conversionsCount: conversionRows.length,
        conversionsRevenue,
      },
      killSwitchActive: settings?.kill_switch_active ?? false,
      workspaceSettings,
      accounts: accounts ?? [],
      rules,
      recentRuns: recentRuns ?? [],
      links: links ?? [],
      followupSequences: followupSequences ?? [],
      copilotTasks: copilotTasks ?? [],
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
