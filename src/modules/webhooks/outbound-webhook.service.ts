/**
 * Outbound webhook dispatcher for Zapier, Make, n8n, HubSpot, and custom CRM endpoints.
 */

import { createHmac } from "node:crypto";
import { workspaceSettingsService } from "@/modules/settings/workspace-settings.service";

export type OutboundEventName =
  | "dm.sent"
  | "link.clicked"
  | "conversion.recorded"
  | "account.restricted"
  | "followup.ready"
  | "followup.sent";

export const outboundWebhookService = {
  async emit(
    workspaceId: string,
    event: OutboundEventName,
    data: Record<string, unknown>,
  ): Promise<void> {
    try {
      const settings = await workspaceSettingsService.getForWorkspace(workspaceId);
      if (!settings.outboundWebhookUrl) return;

      const body = JSON.stringify({
        event,
        workspaceId,
        timestamp: new Date().toISOString(),
        data,
      });

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Insent-Event": event,
      };

      if (settings.outboundWebhookSecret) {
        const sig = createHmac("sha256", settings.outboundWebhookSecret)
          .update(body, "utf8")
          .digest("hex");
        headers["X-Insent-Signature-256"] = `sha256=${sig}`;
      }

      await fetch(settings.outboundWebhookUrl, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Non-blocking outbound integration dispatch
    }
  },
};
