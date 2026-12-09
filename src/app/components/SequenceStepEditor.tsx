"use client";

import { Trash2 } from "lucide-react";

export interface StepDraft {
  actionMode: "hitl_dm_copilot" | "comment_reply" | "outbound_webhook";
  delayMinutes: string;
  conditionType: "always" | "if_no_click" | "if_clicked" | "if_no_reply";
  messageTemplate: string;
  destinationRef: string;
}

interface SequenceStepEditorProps {
  index: number;
  step: StepDraft;
  canDelete: boolean;
  onChange: (patch: Partial<StepDraft>) => void;
  onDelete: () => void;
}

export function SequenceStepEditor({
  index,
  step,
  canDelete,
  onChange,
  onDelete,
}: SequenceStepEditorProps) {
  return (
    <div className="rounded-xl border border-slate-200 p-3 space-y-2.5 bg-slate-50/40">
      <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
        <span>Step {index + 1}</span>
        {canDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="text-slate-400 hover:text-rose-600"
            aria-label={`Remove step ${index + 1}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <select
          value={step.actionMode}
          onChange={(e) => onChange({ actionMode: e.target.value as StepDraft["actionMode"] })}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        >
          <option value="hitl_dm_copilot">1-Click DM Copilot</option>
          <option value="comment_reply">Nested Comment Follow-Up</option>
          <option value="outbound_webhook">CRM / Slack Webhook</option>
        </select>
        <select
          value={step.conditionType}
          onChange={(e) =>
            onChange({ conditionType: e.target.value as StepDraft["conditionType"] })
          }
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        >
          <option value="if_no_click">Only if NOT clicked</option>
          <option value="always">Always run</option>
          <option value="if_clicked">Only if clicked</option>
          <option value="if_no_reply">Only if no reply</option>
        </select>
        <input
          type="number"
          min={0}
          max={43200}
          value={step.delayMinutes}
          onChange={(e) => onChange({ delayMinutes: e.target.value })}
          placeholder="Delay (mins)"
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        />
      </div>

      <textarea
        rows={2}
        required
        value={step.messageTemplate}
        onChange={(e) => onChange({ messageTemplate: e.target.value })}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
      />
    </div>
  );
}
