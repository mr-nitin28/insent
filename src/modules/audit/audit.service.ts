/**
 * Audit logging service for security & operational observability.
 */

import { supabaseAdmin } from "@/lib/supabase";

export const auditService = {
  async record(
    workspaceId: string,
    action: string,
    actorId: string,
    details: Record<string, unknown> = {},
  ): Promise<void> {
    try {
      await supabaseAdmin.from("audit_log").insert({
        workspace_id: workspaceId,
        action,
        actor_id: actorId,
        details,
      });
    } catch {
      // Non-blocking audit trail
    }
  },
};
