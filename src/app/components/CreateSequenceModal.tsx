"use client";

import { useState } from "react";
import { X, GitBranch, Plus } from "lucide-react";
import type { DashboardAccount } from "./types";
import { SequenceStepEditor, type StepDraft } from "./SequenceStepEditor";

interface CreateSequenceModalProps {
  isOpen: boolean;
  accounts: DashboardAccount[];
  onClose: () => void;
  onCreated: () => void;
}

export function CreateSequenceModal({
  isOpen,
  accounts,
  onClose,
  onCreated,
}: CreateSequenceModalProps) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [name, setName] = useState("LinkedIn Resource Follow-Up");
  const [stopOnClick, setStopOnClick] = useState(true);
  const [stopOnReply, setStopOnReply] = useState(true);
  const [steps, setSteps] = useState<StepDraft[]>([
    {
      actionMode: "hitl_dm_copilot",
      delayMinutes: "120",
      conditionType: "if_no_click",
      messageTemplate:
        "{Hey|Hi} {username}, saw your comment! Here is the direct link in case you missed it: {link}",
      destinationRef: "",
    },
  ]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const activeAccountId =
    (accountId && accounts.some((a) => a.id === accountId) ? accountId : accounts[0]?.id) || "";

  function addStep() {
    if (steps.length >= 4) return;
    setSteps([
      ...steps,
      {
        actionMode: "comment_reply",
        delayMinutes: "1440",
        conditionType: "if_no_click",
        messageTemplate: "Quick check-in {username} — let us know if you need the walkthrough!",
        destinationRef: "",
      },
    ]);
  }

  function updateStep(index: number, patch: Partial<StepDraft>) {
    setSteps(steps.map((s, idx) => (idx === index ? { ...s, ...patch } : s)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeAccountId) return setError("Connect an account first");
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/followups/sequences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: activeAccountId,
          name: name.trim(),
          stopOnLinkClick: stopOnClick,
          stopOnReply,
          stopOnConversion: true,
          steps: steps.map((s, idx) => ({
            stepOrder: idx + 1,
            actionMode: s.actionMode,
            delayMinutes: Number(s.delayMinutes) || 0,
            conditionType: s.conditionType,
            messageTemplate: s.messageTemplate.trim(),
            destinationRef: s.destinationRef.trim() || null,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create sequence");
      onCreated();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-3 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <GitBranch className="h-5 w-5 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-800">Create Follow-Up Sequence</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Channel Account
              </label>
              <select
                value={activeAccountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    [{acc.platform.toUpperCase()}] {acc.name || `@${acc.username}`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sequence Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={stopOnClick}
                onChange={(e) => setStopOnClick(e.target.checked)}
              />
              Stop automatically on link click
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={stopOnReply}
                onChange={(e) => setStopOnReply(e.target.checked)}
              />
              Stop automatically on thread reply
            </label>
          </div>

          <div className="space-y-3">
            {steps.map((step, idx) => (
              <SequenceStepEditor
                key={idx}
                index={idx}
                step={step}
                canDelete={steps.length > 1}
                onChange={(patch) => updateStep(idx, patch)}
                onDelete={() => setSteps(steps.filter((_, i) => i !== idx))}
              />
            ))}
          </div>

          {steps.length < 4 && (
            <button
              type="button"
              onClick={addStep}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" /> Add Follow-Up Step
            </button>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {loading ? "Saving..." : "Create Sequence"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
