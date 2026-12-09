"use client";

import { useEffect, useState } from "react";
import { Header } from "./components/Header";
import { StatsCards } from "./components/StatsCards";
import { ConnectedAccountsCard } from "./components/ConnectedAccountsCard";
import { AutomationRulesCard } from "./components/AutomationRulesCard";
import { FollowUpCopilotCard } from "./components/FollowUpCopilotCard";
import { FollowUpSequencesCard } from "./components/FollowUpSequencesCard";
import { RecentRunsCard } from "./components/RecentRunsCard";
import { TrackedLinksCard } from "./components/TrackedLinksCard";
import { RuleTesterCard } from "./components/RuleTesterCard";
import { ConnectAccountModal } from "./components/ConnectAccountModal";
import { LinkedInOrgSelectModal } from "./components/LinkedInOrgSelectModal";
import { CreateRuleModal } from "./components/CreateRuleModal";
import { CreateSequenceModal } from "./components/CreateSequenceModal";
import { WorkspaceSettingsModal } from "./components/WorkspaceSettingsModal";
import { AuthGateCard } from "./components/AuthGateCard";
import { useDashboardState } from "./components/useDashboardState";
import type { DashboardRule } from "./components/types";
import { Info, CheckCircle2, AlertCircle } from "lucide-react";

export default function DashboardPage() {
  const {
    data,
    loading,
    needsAuth,
    authRequired,
    isDraining,
    toast,
    setLoading,
    setNeedsAuth,
    showToast,
    refreshData,
    handleToggleKillSwitch,
    handleDrainQueue,
    handleSignOut,
  } = useDashboardState();

  const [isConnectOpen, setIsConnectOpen] = useState(false);
  const [isOrgSelectOpen, setIsOrgSelectOpen] = useState(false);
  const [isRuleOpen, setIsRuleOpen] = useState(false);
  const [isSeqOpen, setIsSeqOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<DashboardRule | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("linkedin_org_select") === "1") {
      const timer = setTimeout(() => {
        setIsOrgSelectOpen(true);
        window.history.replaceState({}, "", "/");
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, []);

  if (needsAuth) {
    return (
      <AuthGateCard
        onAuthenticated={() => {
          setNeedsAuth(false);
          setLoading(true);
          void refreshData().finally(() => setLoading(false));
        }}
      />
    );
  }

  return (
    <main className="mx-auto max-w-7xl px-3.5 py-5 sm:px-6 sm:py-8 lg:px-8">
      {toast && (
        <div
          className={`fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:bottom-5 sm:max-w-md z-50 flex items-center gap-2 rounded-xl px-4 py-3 text-xs font-medium text-white shadow-2xl ${
            toast.type === "success" ? "bg-emerald-600" : "bg-rose-600"
          }`}
        >
          {toast.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span className="truncate">{toast.message}</span>
        </div>
      )}

      <Header
        brandName={data?.workspaceSettings?.brandName}
        killSwitchActive={data?.killSwitchActive ?? false}
        isDraining={isDraining}
        showSignOut={authRequired}
        onToggleKillSwitch={handleToggleKillSwitch}
        onDrainQueue={handleDrainQueue}
        onOpenConnectModal={() => setIsConnectOpen(true)}
        onOpenCreateRuleModal={() => {
          setEditingRule(null);
          setIsRuleOpen(true);
        }}
        onOpenSettingsModal={() => setIsSettingsOpen(true)}
        onSignOut={handleSignOut}
        onRefresh={() => void refreshData()}
      />

      <div className="mb-6 sm:mb-8 rounded-2xl border border-amber-200/70 bg-gradient-to-r from-amber-50/70 via-white to-blue-50/50 p-3.5 sm:p-4 text-xs text-slate-700">
        <div className="flex items-start gap-2.5 sm:gap-3">
          <Info className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <p className="leading-relaxed text-slate-600 font-normal">
            <span className="inline-flex items-center rounded-md bg-amber-100/80 px-2 py-0.5 text-[11px] font-medium text-amber-800 border border-amber-200/80 mr-1.5">
              Platform Compliance
            </span>
            Instagram enforces a 6.5-day private reply window. LinkedIn Company Pages use official
            Community Management APIs (instant nested replies, 24h PII auto-scrub, and Section 8.2
            compliant 1-Click DM Follow-Up Copilot).
          </p>
        </div>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 sm:grid-cols-3 lg:grid-cols-6 mb-6 sm:mb-8 animate-pulse">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-24 rounded-2xl border border-slate-200/70 bg-white" />
          ))}
        </div>
      ) : data ? (
        <StatsCards stats={data.stats} />
      ) : null}

      <div className="grid grid-cols-1 gap-6 sm:gap-8 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <ConnectedAccountsCard
            accounts={data?.accounts ?? []}
            onOpenConnectModal={() => setIsConnectOpen(true)}
            onAccountDeleted={() => {
              showToast("success", "Channel disconnected");
              void refreshData();
            }}
          />

          <AutomationRulesCard
            rules={data?.rules ?? []}
            onOpenCreateRuleModal={() => {
              setEditingRule(null);
              setIsRuleOpen(true);
            }}
            onEditRule={(rule) => {
              setEditingRule(rule);
              setIsRuleOpen(true);
            }}
            onRuleUpdated={() => {
              showToast("success", "Automation rule updated");
              void refreshData();
            }}
          />

          <FollowUpSequencesCard
            sequences={data?.followupSequences ?? []}
            onOpenCreateModal={() => setIsSeqOpen(true)}
            onUpdated={(msg) => {
              showToast("success", msg);
              void refreshData();
            }}
          />
        </div>

        <div className="space-y-6">
          <FollowUpCopilotCard
            tasks={data?.copilotTasks ?? []}
            onTaskCompleted={(msg) => {
              showToast("success", msg);
              void refreshData();
            }}
          />
          <RuleTesterCard accounts={data?.accounts ?? []} />
          <RecentRunsCard runs={data?.recentRuns ?? []} />
          <TrackedLinksCard links={data?.links ?? []} />
        </div>
      </div>

      <ConnectAccountModal
        isOpen={isConnectOpen}
        onClose={() => setIsConnectOpen(false)}
        onConnected={() => {
          showToast("success", "Channel successfully connected!");
          void refreshData();
        }}
      />

      <LinkedInOrgSelectModal
        isOpen={isOrgSelectOpen}
        onClose={() => setIsOrgSelectOpen(false)}
        onConnected={() => {
          showToast("success", "LinkedIn Company Page(s) connected!");
          void refreshData();
        }}
      />

      <CreateRuleModal
        key={editingRule?.id ?? "new"}
        isOpen={isRuleOpen}
        accounts={data?.accounts ?? []}
        sequences={data?.followupSequences ?? []}
        initialRule={editingRule}
        workspaceSettings={data?.workspaceSettings}
        onClose={() => {
          setIsRuleOpen(false);
          setEditingRule(null);
        }}
        onRuleSaved={(isEdit) => {
          showToast("success", isEdit ? "Automation rule updated!" : "Automation rule created!");
          void refreshData();
        }}
      />

      <CreateSequenceModal
        key={isSeqOpen ? "seq-open" : "seq-closed"}
        isOpen={isSeqOpen}
        accounts={data?.accounts ?? []}
        onClose={() => setIsSeqOpen(false)}
        onCreated={() => {
          showToast("success", "Follow-up sequence created!");
          void refreshData();
        }}
      />

      <WorkspaceSettingsModal
        key={data?.workspaceSettings?.brandName ?? "ws-settings"}
        isOpen={isSettingsOpen}
        initialSettings={data?.workspaceSettings}
        onClose={() => setIsSettingsOpen(false)}
        onSaved={() => {
          showToast("success", "Workspace settings saved!");
          void refreshData();
        }}
      />
    </main>
  );
}
