"use client";

import {
  MessageCircle,
  MessageSquare,
  Radio,
  Clock,
  ShieldCheck,
  CornerDownRight,
} from "lucide-react";
import { useState } from "react";
import type { FollowupSequenceData, QuickReplyOption, TriggerType } from "./types";
import { QuickRepliesInput } from "./QuickRepliesInput";

interface RuleAdvancedFieldsProps {
  platform?: "instagram" | "linkedin";
  triggerType: TriggerType;
  catchAll: boolean;
  excludeKeywords: string[];
  followGateEnabled: boolean;
  followGateMessage: string;
  delaySeconds: string;
  quickReplies: QuickReplyOption[];
  followupSequenceId?: string;
  sequences?: FollowupSequenceData[];
  onChangeTriggerType: (t: TriggerType) => void;
  onChangeCatchAll: (val: boolean) => void;
  onChangeExcludeKeywords: (kws: string[]) => void;
  onChangeFollowGateEnabled: (val: boolean) => void;
  onChangeFollowGateMessage: (msg: string) => void;
  onChangeDelaySeconds: (val: string) => void;
  onChangeQuickReplies: (qrs: QuickReplyOption[]) => void;
  onChangeFollowupSequenceId?: (id: string) => void;
}

const IG_TRIGGERS: Array<{ id: TriggerType; label: string; icon: typeof MessageSquare }> = [
  { id: "comment", label: "Post/Reel Comment", icon: MessageSquare },
  { id: "story_reply", label: "Story Reply", icon: Clock },
  { id: "dm", label: "Direct Message", icon: MessageCircle },
  { id: "live_comment", label: "Live Comment", icon: Radio },
];

const LI_TRIGGERS: Array<{ id: TriggerType; label: string; icon: typeof MessageSquare }> = [
  { id: "comment", label: "Post Comment", icon: MessageSquare },
  { id: "comment_reply", label: "Thread Follow-Up", icon: CornerDownRight },
];

export function RuleAdvancedFields({
  platform = "instagram",
  triggerType,
  catchAll,
  excludeKeywords,
  followGateEnabled,
  followGateMessage,
  delaySeconds,
  quickReplies,
  followupSequenceId = "",
  sequences = [],
  onChangeTriggerType,
  onChangeCatchAll,
  onChangeExcludeKeywords,
  onChangeFollowGateEnabled,
  onChangeFollowGateMessage,
  onChangeDelaySeconds,
  onChangeQuickReplies,
  onChangeFollowupSequenceId,
}: RuleAdvancedFieldsProps) {
  const [exInput, setExInput] = useState("");
  const isLinkedIn = platform === "linkedin";
  const triggers = isLinkedIn ? LI_TRIGGERS : IG_TRIGGERS;

  function addExclude() {
    const t = exInput.trim();
    if (t && !excludeKeywords.includes(t)) {
      onChangeExcludeKeywords([...excludeKeywords, t]);
      setExInput("");
    }
  }

  return (
    <div className="space-y-3">
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1.5">Channel Trigger</label>
        <div
          className={`grid gap-1.5 rounded-xl bg-slate-100 p-1 ${
            isLinkedIn ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"
          }`}
        >
          {triggers.map((t) => {
            const Icon = t.icon;
            const active = triggerType === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTriggerType(t.id)}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                  active
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3">
        <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={catchAll}
            onChange={(e) => onChangeCatchAll(e.target.checked)}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <strong className="font-medium block">Catch-All Fallback</strong>
            <span className="text-[11px] text-slate-500">
              Match any message when no keyword rule wins
            </span>
          </span>
        </label>

        {!isLinkedIn ? (
          <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={followGateEnabled}
              onChange={(e) => onChangeFollowGateEnabled(e.target.checked)}
              className="mt-0.5 rounded border-slate-300"
            />
            <span>
              <strong className="font-medium flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Follow-to-Unlock Gate
              </strong>
              <span className="text-[11px] text-slate-500">
                Ask non-followers to follow before sending link
              </span>
            </span>
          </label>
        ) : (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Follow-Up Sequence (Optional)
            </label>
            <select
              value={followupSequenceId}
              onChange={(e) => onChangeFollowupSequenceId?.(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              <option value="">None (Instant reply only)</option>
              {sequences.map((seq) => (
                <option key={seq.id} value={seq.id}>
                  {seq.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!isLinkedIn && followGateEnabled && (
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Follow-Gate Prompt Message
          </label>
          <input
            type="text"
            value={followGateMessage}
            onChange={(e) => onChangeFollowGateMessage(e.target.value)}
            placeholder="Hey @{username}! Follow us and tap below to unlock your link."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Negative / Exclude Keywords
          </label>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={exInput}
              onChange={(e) => setExInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addExclude();
                }
              }}
              placeholder="e.g. spam, scam"
              className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={addExclude}
              className="rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              Add
            </button>
          </div>
          {excludeKeywords.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {excludeKeywords.map((kw) => (
                <span
                  key={kw}
                  className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700 border border-rose-200"
                >
                  {kw}
                  <button
                    type="button"
                    onClick={() => onChangeExcludeKeywords(excludeKeywords.filter((x) => x !== kw))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Delay (Seconds)</label>
          <input
            type="number"
            min={0}
            max={3600}
            value={delaySeconds}
            onChange={(e) => onChangeDelaySeconds(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>
      </div>

      {!isLinkedIn && (
        <QuickRepliesInput
          quickReplies={quickReplies}
          onChangeQuickReplies={onChangeQuickReplies}
        />
      )}
    </div>
  );
}
