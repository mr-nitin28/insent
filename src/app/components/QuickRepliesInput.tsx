"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { QuickReplyOption } from "./types";

interface QuickRepliesInputProps {
  quickReplies: QuickReplyOption[];
  onChangeQuickReplies: (qrs: QuickReplyOption[]) => void;
}

export function QuickRepliesInput({ quickReplies, onChangeQuickReplies }: QuickRepliesInputProps) {
  const [qrTitle, setQrTitle] = useState("");

  function addQuickReply() {
    const title = qrTitle.trim();
    if (title && quickReplies.length < 5) {
      onChangeQuickReplies([
        ...quickReplies,
        { title: title.slice(0, 20), payload: `QR_${title.toUpperCase().replace(/\s+/g, "_")}` },
      ]);
      setQrTitle("");
    }
  }

  return (
    <div>
      <label className="block text-xs font-medium text-slate-700 mb-1">
        Quick Reply Buttons (Optional, max 5)
      </label>
      <div className="flex gap-1.5">
        <input
          type="text"
          maxLength={20}
          value={qrTitle}
          onChange={(e) => setQrTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addQuickReply();
            }
          }}
          placeholder="Button label (max 20 chars)"
          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
        />
        <button
          type="button"
          onClick={addQuickReply}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
        >
          <Plus className="h-3 w-3" /> Button
        </button>
      </div>
      {quickReplies.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {quickReplies.map((qr) => (
            <span
              key={qr.payload}
              className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 border border-indigo-200"
            >
              {qr.title}
              <button
                type="button"
                onClick={() =>
                  onChangeQuickReplies(quickReplies.filter((x) => x.payload !== qr.payload))
                }
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
