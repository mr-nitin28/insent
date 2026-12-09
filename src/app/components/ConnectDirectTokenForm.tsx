"use client";

import { Key } from "lucide-react";

interface ConnectDirectTokenFormProps {
  isLinkedIn: boolean;
  username: string;
  accessToken: string;
  accountId: string;
  hourlyCap: string;
  simulationMode: boolean;
  loading: boolean;
  onUsernameChange: (val: string) => void;
  onAccessTokenChange: (val: string) => void;
  onAccountIdChange: (val: string) => void;
  onHourlyCapChange: (val: string) => void;
  onSimulationModeChange: (val: boolean) => void;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function ConnectDirectTokenForm({
  isLinkedIn,
  username,
  accessToken,
  accountId,
  hourlyCap,
  simulationMode,
  loading,
  onUsernameChange,
  onAccessTokenChange,
  onAccountIdChange,
  onHourlyCapChange,
  onSimulationModeChange,
  onCancel,
  onSubmit,
}: ConnectDirectTokenFormProps) {
  return (
    <form onSubmit={onSubmit} className="mt-4 space-y-4">
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">
          {isLinkedIn ? "Page Handle / Vanity Name" : "Instagram Username"}{" "}
          <span className="text-rose-500">*</span>
        </label>
        <input
          type="text"
          required
          value={username}
          onChange={(e) => onUsernameChange(e.target.value)}
          placeholder={isLinkedIn ? "company-page" : "your_handle"}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-slate-900 focus:outline-none"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">
          {isLinkedIn ? "LinkedIn OAuth Access Token" : "Instagram Long-Lived Access Token"}{" "}
          <span className="text-rose-500">*</span>
        </label>
        <textarea
          required
          rows={3}
          value={accessToken}
          onChange={(e) => onAccessTokenChange(e.target.value)}
          placeholder={isLinkedIn ? "AQX..." : "IGQ... or EAA..."}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 placeholder-slate-400 focus:border-slate-900 focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {isLinkedIn ? "Organization URN (Optional)" : "Scoped Account ID (Optional)"}
          </label>
          <input
            type="text"
            value={accountId}
            onChange={(e) => onAccountIdChange(e.target.value)}
            placeholder={isLinkedIn ? "urn:li:organization:12345" : "Auto-detected"}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Hourly Reply Cap</label>
          <input
            type="number"
            min={5}
            max={1000}
            value={hourlyCap}
            onChange={(e) => onHourlyCapChange(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
        <input
          type="checkbox"
          checked={simulationMode}
          onChange={(e) => onSimulationModeChange(e.target.checked)}
          className="rounded border-slate-300"
        />
        <span>Offline simulation token (development testing only)</span>
      </label>

      <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-slate-200/80 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition text-center"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition disabled:opacity-50"
        >
          <Key className="h-3.5 w-3.5" />
          {loading ? "Verifying & Encrypting..." : "Save & Connect"}
        </button>
      </div>
    </form>
  );
}
