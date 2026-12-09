"use client";

import { useState } from "react";
import { GitBranch, Plus, Trash2, Power } from "lucide-react";
import type { FollowupSequenceData } from "./types";

interface FollowUpSequencesCardProps {
  sequences: FollowupSequenceData[];
  onOpenCreateModal: () => void;
  onUpdated: (msg: string) => void;
}

export function FollowUpSequencesCard({
  sequences,
  onOpenCreateModal,
  onUpdated,
}: FollowUpSequencesCardProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handleToggle(seq: FollowupSequenceData) {
    setBusyId(seq.id);
    try {
      const nextStatus = seq.status === "active" ? "paused" : "active";
      const res = await fetch(`/api/followups/sequences/${seq.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) onUpdated(`Sequence ${nextStatus}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(seq: FollowupSequenceData) {
    if (!confirm(`Delete follow-up sequence "${seq.name}"?`)) return;
    setBusyId(seq.id);
    try {
      const res = await fetch(`/api/followups/sequences/${seq.id}`, { method: "DELETE" });
      if (res.ok) onUpdated("Follow-up sequence deleted");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03),0_8px_24px_-4px_rgba(15,23,42,0.05)]">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-800 flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-indigo-600 shrink-0" />
            Follow-Up Sequences
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Multi-step comment &amp; DM Copilot follow-ups that auto-stop on click or reply.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCreateModal}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
        >
          <Plus className="h-3 w-3" />
          New Sequence
        </button>
      </div>

      {sequences.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center bg-slate-50/50">
          <p className="text-xs text-slate-500">
            Create a follow-up sequence and attach it to any LinkedIn or Instagram rule.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {sequences.map((seq) => {
            const isPaused = seq.status === "paused";
            const steps = [...(seq.followup_steps ?? [])].sort(
              (a, b) => a.step_order - b.step_order,
            );
            return (
              <div
                key={seq.id}
                className={`rounded-xl border p-3.5 transition ${
                  isPaused
                    ? "border-slate-200 bg-slate-50 opacity-75"
                    : "border-slate-200/80 bg-white"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-slate-800">{seq.name}</span>
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 border border-indigo-200">
                        {steps.length} step(s)
                      </span>
                      {seq.stop_on_link_click && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 border border-emerald-200">
                          Auto-Stop on Click
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {steps.map((s) => (
                        <span
                          key={s.id}
                          className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"
                        >
                          #{s.step_order}: +{s.delay_minutes}m • {s.action_mode.replace(/_/g, " ")}{" "}
                          ({s.condition_type.replace(/_/g, " ")})
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === seq.id}
                      onClick={() => void handleToggle(seq)}
                      className={`rounded-lg p-1.5 transition ${
                        isPaused
                          ? "text-slate-400 hover:bg-emerald-50 hover:text-emerald-600"
                          : "text-emerald-600 hover:bg-emerald-50"
                      }`}
                      title={isPaused ? "Activate Sequence" : "Pause Sequence"}
                    >
                      <Power className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === seq.id}
                      onClick={() => void handleDelete(seq)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                      title="Delete Sequence"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
