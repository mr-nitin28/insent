"use client";

import { useState } from "react";
import { Send, Copy, Check, ExternalLink, SkipForward, MessageSquarePlus } from "lucide-react";
import type { FollowupCopilotTask } from "./types";

interface FollowUpCopilotCardProps {
  tasks: FollowupCopilotTask[];
  onTaskCompleted: (message: string) => void;
}

export function FollowUpCopilotCard({ tasks, onTaskCompleted }: FollowUpCopilotCardProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleCopyAndOpen(task: FollowupCopilotTask) {
    if (task.rendered_draft && navigator.clipboard) {
      await navigator.clipboard.writeText(task.rendered_draft).catch(() => {});
      setCopiedId(task.id);
      setTimeout(() => setCopiedId(null), 2500);
    }
    const url = task.post_urn.startsWith("urn:li:")
      ? `https://www.linkedin.com/feed/update/${encodeURIComponent(task.post_urn)}/`
      : "https://www.linkedin.com/messaging/";
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function handleComplete(taskId: string, outcome: "sent_manually" | "skipped") {
    setBusyId(taskId);
    try {
      const res = await fetch(`/api/followups/copilot/${taskId}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outcome }),
      });
      if (res.ok) {
        onTaskCompleted(
          outcome === "sent_manually"
            ? "Follow-up marked sent and sequence advanced!"
            : "Follow-up task skipped.",
        );
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03),0_8px_24px_-4px_rgba(15,23,42,0.05)]">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h2 className="text-base font-semibold text-slate-800 flex items-center gap-2">
            <MessageSquarePlus className="h-4 w-4 text-[#0A66C2]" />
            1-Click DM Follow-Up Copilot
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Section 8.2 compliant human-intent drafts ready for 1-click LinkedIn messaging.
          </p>
        </div>
        {tasks.length > 0 && (
          <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-[#0A66C2] border border-blue-200">
            {tasks.length} Ready
          </span>
        )}
      </div>

      {tasks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center bg-slate-50/50">
          <p className="text-xs text-slate-500">
            No follow-up drafts awaiting dispatch. When a scheduled LinkedIn follow-up step matures
            (e.g., if a prospect did not click your tracked link), it appears here.
          </p>
        </div>
      ) : (
        <div className="space-y-3 max-h-[400px] overflow-y-auto pr-1">
          {tasks.map((task) => {
            const isBusy = busyId === task.id;
            const isCopied = copiedId === task.id;
            return (
              <div
                key={task.id}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="font-semibold text-slate-800 truncate">
                    {task.prospect_handle || "LinkedIn Member"}
                    <span className="ml-2 rounded bg-blue-100/80 px-1.5 py-0.5 text-[10px] font-medium text-[#0A66C2]">
                      Step {task.current_step_order}
                    </span>
                  </div>
                  {task.followup_sequences?.name && (
                    <span className="text-[11px] text-slate-500 truncate max-w-[140px]">
                      {task.followup_sequences.name}
                    </span>
                  )}
                </div>

                <p className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700 whitespace-pre-line">
                  {task.rendered_draft || "(Draft unavailable)"}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyAndOpen(task)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A66C2] px-3 py-1.5 text-[11px] font-medium text-white hover:opacity-95 transition"
                  >
                    {isCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {isCopied ? "Copied! Opening..." : "Copy & Open LinkedIn"}
                    <ExternalLink className="h-3 w-3" />
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleComplete(task.id, "sent_manually")}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <Send className="h-3 w-3" />
                      Mark Sent
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleComplete(task.id, "skipped")}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                    >
                      <SkipForward className="h-3 w-3" />
                      Skip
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
