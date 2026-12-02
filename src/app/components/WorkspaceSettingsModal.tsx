"use client";

import { useState } from "react";
import { X, Settings, Save } from "lucide-react";
import type { WorkspaceSettingsData } from "./types";

interface WorkspaceSettingsModalProps {
  isOpen: boolean;
  initialSettings?: WorkspaceSettingsData;
  onClose: () => void;
  onSaved: () => void;
}

export function WorkspaceSettingsModal({
  isOpen,
  initialSettings,
  onClose,
  onSaved,
}: WorkspaceSettingsModalProps) {
  const [brandName, setBrandName] = useState(initialSettings?.brandName ?? "Insent");
  const [shortlinkBaseUrl, setShortlinkBaseUrl] = useState(
    initialSettings?.shortlinkBaseUrl ?? "http://localhost:3000",
  );
  const [disclosureText, setDisclosureText] = useState(initialSettings?.disclosureText ?? "");
  const [dailyCapPerRule, setDailyCapPerRule] = useState(
    String(initialSettings?.defaultDailyCapPerRule ?? 5000),
  );
  const [retentionDays, setRetentionDays] = useState(String(initialSettings?.retentionDays ?? 30));
  const [outboundWebhookUrl, setOutboundWebhookUrl] = useState(
    initialSettings?.outboundWebhookUrl ?? "",
  );
  const [outboundWebhookSecret, setOutboundWebhookSecret] = useState(
    initialSettings?.outboundWebhookSecret ?? "",
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/workspace", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandName,
          shortlinkBaseUrl,
          disclosureText,
          defaultDailyCapPerRule: Number(dailyCapPerRule) || 5000,
          retentionDays: Number(retentionDays) || 30,
          outboundWebhookUrl: outboundWebhookUrl.trim() || null,
          outboundWebhookSecret: outboundWebhookSecret.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save settings");
      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-3 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-[0_20px_50px_rgba(15,23,42,0.18)]">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-slate-700" />
            <h2 className="text-base font-semibold text-slate-800">Universal Workspace Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Brand Name</label>
            <input
              type="text"
              required
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Shortlink Base URL (Redirector Host)
            </label>
            <input
              type="url"
              required
              value={shortlinkBaseUrl}
              onChange={(e) => setShortlinkBaseUrl(e.target.value)}
              placeholder="https://auto.yourdomain.com"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Automated Disclosure Footer
            </label>
            <input
              type="text"
              value={disclosureText}
              onChange={(e) => setDisclosureText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Daily Cap Per Rule
              </label>
              <input
                type="number"
                min={10}
                value={dailyCapPerRule}
                onChange={(e) => setDailyCapPerRule(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                PII Retention (Days)
              </label>
              <input
                type="number"
                min={1}
                value={retentionDays}
                onChange={(e) => setRetentionDays(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Outbound Webhook URL (Zapier / Make / n8n)
            </label>
            <input
              type="url"
              value={outboundWebhookUrl}
              onChange={(e) => setOutboundWebhookUrl(e.target.value)}
              placeholder="https://hooks.zapier.com/..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Outbound Webhook Signing Secret (Optional)
            </label>
            <input
              type="password"
              value={outboundWebhookSecret}
              onChange={(e) => setOutboundWebhookSecret(e.target.value)}
              placeholder="HMAC-SHA256 signing secret"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {loading ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
