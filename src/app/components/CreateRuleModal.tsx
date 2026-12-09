"use client";

import { X, Zap } from "lucide-react";
import type {
  DashboardAccount,
  DashboardRule,
  FollowupSequenceData,
  WorkspaceSettingsData,
} from "./types";
import { KeywordsInput } from "./KeywordsInput";
import { MediaPickerGrid } from "./MediaPickerGrid";
import { RuleAdvancedFields } from "./RuleAdvancedFields";
import { RuleTemplatesFields } from "./RuleTemplatesFields";
import { useRuleFormState } from "./useRuleFormState";

interface CreateRuleModalProps {
  isOpen: boolean;
  accounts: DashboardAccount[];
  sequences?: FollowupSequenceData[];
  initialRule?: DashboardRule | null;
  workspaceSettings?: WorkspaceSettingsData;
  onClose: () => void;
  onRuleSaved: (isEdit: boolean) => void;
}

export function CreateRuleModal({
  isOpen,
  accounts,
  sequences = [],
  initialRule = null,
  workspaceSettings,
  onClose,
  onRuleSaved,
}: CreateRuleModalProps) {
  const form = useRuleFormState(accounts, initialRule, onRuleSaved, onClose, sequences);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-3 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-[0_20px_50px_rgba(15,23,42,0.18)]">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-semibold text-slate-800">
              {form.isEdit ? "Edit Automation Rule" : "Create Automation Rule"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {form.error && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {form.error}
          </div>
        )}

        <form onSubmit={form.handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Target Channel Account
              </label>
              <select
                value={form.currentAccountId}
                disabled={form.isEdit}
                onChange={(e) => {
                  form.setAccountId(e.target.value);
                  form.setSelectedMedia([]);
                  form.setTriggerType("comment");
                  form.setFollowupSequenceId("");
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    [{acc.platform.toUpperCase()}] {acc.name || `@${acc.username}`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Rule Name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => form.setName(e.target.value)}
                placeholder={
                  form.accountPlatform === "linkedin"
                    ? "e.g. LinkedIn Whitepaper Thread Reply"
                    : "e.g. Free Portfolio DM"
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          <RuleAdvancedFields
            platform={form.accountPlatform}
            triggerType={form.triggerType}
            catchAll={form.catchAll}
            excludeKeywords={form.excludeKeywords}
            followGateEnabled={form.followGateEnabled}
            followGateMessage={form.followGateMessage}
            delaySeconds={form.delaySeconds}
            quickReplies={form.quickReplies}
            followupSequenceId={form.followupSequenceId}
            sequences={form.accountSequences}
            onChangeTriggerType={(next) => {
              form.setTriggerType(next);
              if (next === "story_reply") form.setScopeType("story");
            }}
            onChangeCatchAll={form.setCatchAll}
            onChangeExcludeKeywords={form.setExcludeKeywords}
            onChangeFollowGateEnabled={form.setFollowGateEnabled}
            onChangeFollowGateMessage={form.setFollowGateMessage}
            onChangeDelaySeconds={form.setDelaySeconds}
            onChangeQuickReplies={form.setQuickReplies}
            onChangeFollowupSequenceId={form.setFollowupSequenceId}
          />

          {form.triggerType !== "dm" && (
            <MediaPickerGrid
              accountId={form.currentAccountId}
              platform={form.accountPlatform}
              scopeType={form.triggerType === "story_reply" ? "story" : form.scopeType}
              selectedMedia={form.selectedMedia}
              onChangeScopeType={form.setScopeType}
              onChangeSelectedMedia={form.setSelectedMedia}
            />
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Match Mode</label>
              <select
                value={form.matchMode}
                onChange={(e) =>
                  form.setMatchMode(e.target.value as "exact" | "whole_word" | "contains")
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                <option value="whole_word">Whole Word</option>
                <option value="exact">Exact Match</option>
                <option value="contains">Contains Substring</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
              <input
                type="number"
                min={1}
                max={100}
                value={form.priority}
                onChange={(e) => form.setPriority(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          <KeywordsInput keywords={form.keywords} onChange={form.setKeywords} />

          <RuleTemplatesFields
            platform={form.accountPlatform}
            triggerType={form.triggerType}
            destinationRef={form.destinationRef}
            messageTemplate={form.messageTemplate}
            publicReply={form.publicReply}
            accountUsername={form.currentAccount?.username}
            workspaceSettings={workspaceSettings}
            onChangeDestinationRef={form.setDestinationRef}
            onChangeMessageTemplate={form.setMessageTemplate}
            onChangePublicReply={form.setPublicReply}
          />

          <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200/80 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition text-center"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={form.loading}
              className="inline-flex items-center justify-center rounded-xl bg-slate-900 px-5 py-2 text-xs font-medium text-white hover:bg-slate-800 transition disabled:opacity-50"
            >
              {form.loading ? "Saving..." : form.isEdit ? "Update Rule" : "Save Rule"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
