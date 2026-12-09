"use client";

import { useState } from "react";
import { X, Instagram, Linkedin, ArrowRight, ShieldCheck } from "lucide-react";
import { ConnectDirectTokenForm } from "./ConnectDirectTokenForm";

interface ConnectAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnected: () => void;
}

export function ConnectAccountModal({ isOpen, onClose, onConnected }: ConnectAccountModalProps) {
  const [platform, setPlatform] = useState<"instagram" | "linkedin">("instagram");
  const [activeTab, setActiveTab] = useState<"oauth" | "token">("oauth");
  const [username, setUsername] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [accountId, setAccountId] = useState("");
  const [hourlyCap, setHourlyCap] = useState("600");
  const [simulationMode, setSimulationMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const isLinkedIn = platform === "linkedin";

  function handleSelectPlatform(next: "instagram" | "linkedin") {
    setPlatform(next);
    setHourlyCap(next === "linkedin" ? "30" : "600");
    setError(null);
  }

  async function handleDirectConnect(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          username: username.trim().replace(/^@/, ""),
          accessToken: accessToken.trim(),
          accountId: accountId.trim() || undefined,
          hourlyCap: Number(hourlyCap) || (isLinkedIn ? 30 : 600),
          simulationMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to connect account");
      onConnected();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function handleOAuthRedirect() {
    window.location.href = isLinkedIn ? "/api/oauth/linkedin/connect" : "/api/oauth/connect";
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-3 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-[0_20px_50px_rgba(15,23,42,0.18)]">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl text-white font-medium text-sm ${
                isLinkedIn
                  ? "bg-[#0A66C2]"
                  : "bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600"
              }`}
            >
              {isLinkedIn ? <Linkedin className="h-4 w-4" /> : "IG"}
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-800">
                {isLinkedIn ? "Connect LinkedIn Company Page" : "Connect Instagram Account"}
              </h2>
              <p className="text-xs font-normal text-slate-500">
                AES-256-GCM token encryption &amp; CSRF-protected OAuth 2.0.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => handleSelectPlatform("instagram")}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
              !isLinkedIn
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Instagram className="h-3.5 w-3.5 text-rose-500" />
            Instagram
          </button>
          <button
            type="button"
            onClick={() => handleSelectPlatform("linkedin")}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
              isLinkedIn
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Linkedin className="h-3.5 w-3.5 text-[#0A66C2]" />
            LinkedIn Page
          </button>
        </div>

        <div className="mt-3 flex rounded-xl bg-slate-100/80 p-1 border border-slate-200/70 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveTab("oauth")}
            className={`flex-1 rounded-lg py-1.5 transition ${
              activeTab === "oauth"
                ? "bg-white text-slate-800 shadow-[0_1px_3px_rgba(0,0,0,0.06)]"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {isLinkedIn ? "LinkedIn OAuth 2.0" : "Instagram OAuth Login"}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("token")}
            className={`flex-1 rounded-lg py-1.5 transition ${
              activeTab === "token"
                ? "bg-white text-slate-800 shadow-[0_1px_3px_rgba(0,0,0,0.06)]"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            Direct Token
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        {activeTab === "token" ? (
          <ConnectDirectTokenForm
            isLinkedIn={isLinkedIn}
            username={username}
            accessToken={accessToken}
            accountId={accountId}
            hourlyCap={hourlyCap}
            simulationMode={simulationMode}
            loading={loading}
            onUsernameChange={setUsername}
            onAccessTokenChange={setAccessToken}
            onAccountIdChange={setAccountId}
            onHourlyCapChange={setHourlyCap}
            onSimulationModeChange={setSimulationMode}
            onCancel={onClose}
            onSubmit={handleDirectConnect}
          />
        ) : (
          <div className="mt-4 space-y-4 py-2 text-center">
            <div
              className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-white ${
                isLinkedIn
                  ? "bg-[#0A66C2]"
                  : "bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600"
              }`}
            >
              {isLinkedIn ? <Linkedin className="h-7 w-7" /> : <Instagram className="h-7 w-7" />}
            </div>
            <div className="max-w-xs mx-auto">
              <h3 className="text-sm font-semibold text-slate-800">
                {isLinkedIn ? "Authorize LinkedIn Company Page" : "Authorize with Instagram"}
              </h3>
              <p className="mt-1 text-xs font-normal text-slate-500">
                {isLinkedIn
                  ? "Uses official LinkedIn Community Management API for instant nested comment replies & compliant DM Copilot follow-ups."
                  : "Redirects to Meta to approve comment, story, and DM automation permissions."}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-left flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              <p className="text-[11px] text-slate-600 font-normal">
                {isLinkedIn
                  ? "Zero browser scraping or session cookies (Section 8.2 safe). Member PII auto-scrubs after 24 hours."
                  : "OAuth state is bound in a signed HttpOnly cookie and tokens are encrypted at rest with AES-256-GCM."}
              </p>
            </div>
            <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200/80 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition text-center"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleOAuthRedirect}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-5 py-2 text-xs font-medium text-white hover:opacity-95 transition ${
                  isLinkedIn
                    ? "bg-[#0A66C2]"
                    : "bg-gradient-to-r from-amber-500 via-rose-500 to-purple-600"
                }`}
              >
                {isLinkedIn ? "Continue to LinkedIn" : "Continue to Meta"}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
