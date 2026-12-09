"use client";

import { Eye, AlertTriangle } from "lucide-react";
import { previewTemplate } from "@/core/templates";

interface RulePreviewProps {
  messageTemplate: string;
  disclosureText?: string;
  shortlinkBaseUrl?: string;
  accountUsername?: string;
  maxLength?: number;
}

export function RulePreview({
  messageTemplate,
  disclosureText,
  shortlinkBaseUrl = "https://localhost:3000",
  accountUsername = "your_brand",
  maxLength = 1000,
}: RulePreviewProps) {
  const { rendered, length, error } = previewTemplate(
    messageTemplate,
    {
      username: "creator_fan",
      link: `${shortlinkBaseUrl.replace(/\/+$/, "")}/r/a1b2c3d4`,
      post_id: "17984512345",
      account_username: accountUsername,
    },
    disclosureText,
    maxLength,
  );

  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 shadow-[inset_0_1px_2px_rgba(0,0,0,0.02)]">
      <div className="flex items-center justify-between mb-1.5">
        <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
          <Eye className="h-3 w-3 text-slate-400" /> Live Reply Preview (Spintax + Disclosure)
        </div>
        <span
          className={`text-[10px] font-mono ${length > maxLength ? "text-rose-600 font-semibold" : "text-slate-400"}`}
        >
          {length}/{maxLength} chars
        </span>
      </div>
      <p className="text-xs text-slate-700 whitespace-pre-line font-normal">{rendered}</p>
      {error && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-rose-600">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
