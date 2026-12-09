"use client";

import { useState } from "react";
import { FlaskConical, Play, CheckCircle2, XCircle } from "lucide-react";
import type { DashboardAccount, TriggerType } from "./types";

interface RuleTesterCardProps {
  accounts: DashboardAccount[];
}

interface TestResponse {
  matched: boolean;
  ruleName?: string;
  matchedKeyword?: string;
  followGateEnabled?: boolean;
  renderedDm?: string;
  evaluatedRulesCount?: number;
}

export function RuleTesterCard({ accounts }: RuleTesterCardProps) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [triggerType, setTriggerType] = useState<TriggerType>("comment");
  const [text, setText] = useState("Hey, send me the link please!");
  const [postId, setPostId] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<TestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeAccountId =
    (accountId && accounts.some((a) => a.id === accountId) ? accountId : accounts[0]?.id) || "";
  const activeAccount = accounts.find((a) => a.id === activeAccountId);
  const isLinkedIn = activeAccount?.platform === "linkedin";

  async function handleRunTest(e: React.FormEvent) {
    e.preventDefault();
    if (!activeAccountId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/automations/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: activeAccountId,
          triggerType,
          text,
          postId: postId.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Test failed");
      setResult(json as TestResponse);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03),0_8px_24px_-4px_rgba(15,23,42,0.05)]">
      <div className="mb-3">
        <h2 className="text-base font-semibold text-slate-800 flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-indigo-600" />
          Dry-Run Rule Sandbox
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Simulate incoming comments, story replies, or DMs safely with zero API calls.
        </p>
      </div>

      {accounts.length === 0 ? (
        <p className="text-xs text-slate-400 italic">Connect an account to test matching rules.</p>
      ) : (
        <form onSubmit={handleRunTest} className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <select
              value={activeAccountId}
              onChange={(e) => {
                setAccountId(e.target.value);
                setTriggerType("comment");
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  [{a.platform.toUpperCase()}] {a.name || `@${a.username}`}
                </option>
              ))}
            </select>

            <select
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as TriggerType)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              <option value="comment">{isLinkedIn ? "LinkedIn Comment" : "Comment"}</option>
              {isLinkedIn ? (
                <option value="comment_reply">Thread Follow-Up</option>
              ) : (
                <>
                  <option value="story_reply">Story Reply</option>
                  <option value="dm">Direct Message</option>
                  <option value="live_comment">Live Comment</option>
                </>
              )}
            </select>
          </div>

          <input
            type="text"
            required
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Sample comment or DM text..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
          />

          <div className="flex gap-2">
            <input
              type="text"
              value={postId}
              onChange={(e) => setPostId(e.target.value)}
              placeholder="Optional Post/Story ID"
              className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition disabled:opacity-50"
            >
              <Play className="h-3 w-3" />
              {loading ? "Testing..." : "Test"}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="mt-3 rounded-lg bg-rose-50 border border-rose-200 p-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {result && (
        <div
          className={`mt-3 rounded-xl border p-3 text-xs ${
            result.matched
              ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
              : "border-slate-200 bg-slate-50 text-slate-600"
          }`}
        >
          {result.matched ? (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>
                  Matched &ldquo;{result.ruleName}&rdquo; ({result.matchedKeyword})
                </span>
              </div>
              <p className="text-[11px] text-slate-700 whitespace-pre-line bg-white/80 rounded-lg p-2 border border-emerald-200/70">
                {result.renderedDm}
              </p>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <XCircle className="h-4 w-4 text-slate-400 shrink-0" />
              <span>No active rule matched ({result.evaluatedRulesCount ?? 0} evaluated).</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
