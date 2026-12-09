"use client";

import { useEffect, useState } from "react";
import { X, Linkedin, CheckSquare, Square, Loader2 } from "lucide-react";

interface PendingOrg {
  id: string;
  urn: string;
  localizedName: string;
  vanityName?: string;
}

interface LinkedInOrgSelectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnected: () => void;
}

export function LinkedInOrgSelectModal({
  isOpen,
  onClose,
  onConnected,
}: LinkedInOrgSelectModalProps) {
  const [orgs, setOrgs] = useState<PendingOrg[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    async function loadOrgs() {
      setLoading(true);
      try {
        const res = await fetch("/api/accounts/linkedin/select");
        const data = (await res.json()) as { organizations?: PendingOrg[] };
        if (!active) return;
        const list = data.organizations ?? [];
        setOrgs(list);
        if (list[0]) setSelected(new Set([list[0].urn]));
      } catch {
        if (active) setError("Unable to load LinkedIn Company Pages");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadOrgs();
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  function toggleUrn(urn: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(urn)) next.delete(urn);
      else next.add(urn);
      return next;
    });
  }

  async function handleConfirm() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/accounts/linkedin/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationUrns: Array.from(selected) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to connect selected pages");
      onConnected();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-3 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Linkedin className="h-5 w-5 text-[#0A66C2]" />
            <h2 className="text-base font-semibold text-slate-800">Select LinkedIn Pages</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading admin Company Pages...
          </div>
        ) : (
          <div className="mt-3 space-y-2 max-h-64 overflow-y-auto">
            {orgs.map((org) => {
              const checked = selected.has(org.urn);
              return (
                <button
                  key={org.urn}
                  type="button"
                  onClick={() => toggleUrn(org.urn)}
                  className={`w-full flex items-center justify-between rounded-xl border p-3 text-left text-xs transition ${
                    checked
                      ? "border-[#0A66C2] bg-blue-50/50 text-slate-900"
                      : "border-slate-200 hover:bg-slate-50 text-slate-700"
                  }`}
                >
                  <div>
                    <div className="font-semibold">{org.localizedName}</div>
                    <div className="text-[11px] font-mono text-slate-400">{org.urn}</div>
                  </div>
                  {checked ? (
                    <CheckSquare className="h-4 w-4 text-[#0A66C2] shrink-0" />
                  ) : (
                    <Square className="h-4 w-4 text-slate-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || selected.size === 0}
            onClick={handleConfirm}
            className="rounded-xl bg-[#0A66C2] px-4 py-2 text-xs font-medium text-white hover:opacity-95 disabled:opacity-50"
          >
            {saving ? "Connecting..." : `Connect ${selected.size} Page(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}
