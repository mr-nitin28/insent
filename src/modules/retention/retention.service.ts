/**
 * Retention service for GDPR and platform-specific privacy compliance.
 * - LinkedIn: scrubs member commenter identifiers and comment text after 24 hours.
 * - Instagram: scrubs commenter PII after configured retentionDays (default 30 days).
 */

import { supabaseAdmin } from "@/lib/supabase";
import { businessConfig } from "@/config/business.config";

export const retentionService = {
  async purgeExpiredCommentData(retentionDays?: number): Promise<number> {
    const days = retentionDays ?? businessConfig.limits.retentionDays;
    const igCutoff = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
    const linkedInHours = businessConfig.channelDefaults?.linkedin?.piiRetentionHours ?? 24;
    const liCutoff = new Date(Date.now() - linkedInHours * 3600 * 1000).toISOString();
    const nowIso = new Date().toISOString();

    let purgedTotal = 0;

    // 1. LinkedIn strict 24-hour member PII scrub
    try {
      const { data: liData } = await supabaseAdmin
        .from("automation_runs")
        .update({
          commenter_id: null,
          commenter_username: "[redacted]",
          comment_text: "[redacted]",
          actor_urn: null,
          updated_at: nowIso,
        })
        .eq("channel_platform", "linkedin")
        .lt("created_at", liCutoff)
        .not("commenter_id", "is", null)
        .select("id");
      purgedTotal += liData?.length ?? 0;
    } catch {
      // Migration 0006 optional fallback
    }

    // 2. Follow-up enrollments expired PII scrub
    try {
      const { data: fuData } = await supabaseAdmin
        .from("followup_enrollments")
        .update({
          prospect_urn: null,
          prospect_handle: "[redacted]",
          rendered_draft: null,
          status: "expired_pii",
          updated_at: nowIso,
        })
        .lt("pii_expires_at", nowIso)
        .not("prospect_urn", "is", null)
        .select("id");
      purgedTotal += fuData?.length ?? 0;
    } catch {
      // Migration 0007 optional fallback
    }

    // 3. Default / Instagram retentionDays purge
    const { data, error } = await supabaseAdmin
      .from("automation_runs")
      .update({
        commenter_id: null,
        commenter_username: "[redacted]",
        comment_text: "[redacted]",
        updated_at: nowIso,
      })
      .lt("created_at", igCutoff)
      .not("commenter_id", "is", null)
      .select("id");

    if (error) {
      throw new Error(`Failed to execute data retention purge: ${error.message}`);
    }

    return purgedTotal + (data?.length ?? 0);
  },
};
