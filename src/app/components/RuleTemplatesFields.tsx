"use client";

import type { TriggerType, WorkspaceSettingsData } from "./types";
import { RulePreview } from "./RulePreview";

interface RuleTemplatesFieldsProps {
  platform?: "instagram" | "linkedin";
  triggerType: TriggerType;
  destinationRef: string;
  messageTemplate: string;
  publicReply: string;
  accountUsername?: string;
  workspaceSettings?: WorkspaceSettingsData;
  onChangeDestinationRef: (val: string) => void;
  onChangeMessageTemplate: (val: string) => void;
  onChangePublicReply: (val: string) => void;
}

export function RuleTemplatesFields({
  platform = "instagram",
  triggerType,
  destinationRef,
  messageTemplate,
  publicReply,
  accountUsername,
  workspaceSettings,
  onChangeDestinationRef,
  onChangeMessageTemplate,
  onChangePublicReply,
}: RuleTemplatesFieldsProps) {
  const isLinkedIn = platform === "linkedin";

  return (
    <div className="space-y-4">
      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">
          Destination URL (HTTPS) or Ecosystem Slug
        </label>
        <input
          type="text"
          required
          value={destinationRef}
          onChange={(e) => onChangeDestinationRef(e.target.value)}
          placeholder="https://... or creator/offer"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1">
          {isLinkedIn ? "Nested Comment Reply Template" : "Message Template"} (Supports{" "}
          {"{username}"}, {"{link}"}, {"{post_id}"}, Spintax)
        </label>
        <textarea
          required
          rows={3}
          value={messageTemplate}
          onChange={(e) => onChangeMessageTemplate(e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
        />
      </div>

      <RulePreview
        messageTemplate={messageTemplate}
        disclosureText={workspaceSettings?.disclosureText}
        shortlinkBaseUrl={workspaceSettings?.shortlinkBaseUrl}
        accountUsername={accountUsername}
        maxLength={isLinkedIn ? 1250 : 1000}
      />

      {!isLinkedIn && triggerType === "comment" && (
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Public Comment Reply (Optional)
          </label>
          <input
            type="text"
            value={publicReply}
            onChange={(e) => onChangePublicReply(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>
      )}
    </div>
  );
}
