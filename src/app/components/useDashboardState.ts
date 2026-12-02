"use client";

import { useEffect, useState, useCallback } from "react";
import type { DashboardData } from "./types";

export function useDashboardState() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [isDraining, setIsDraining] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const showToast = useCallback((type: "success" | "error", message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 5000);
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/stats", { cache: "no-store" });
      if (res.status === 401) {
        setNeedsAuth(true);
        setAuthRequired(true);
        return;
      }
      if (res.ok) {
        const json: DashboardData = await res.json();
        setNeedsAuth(false);
        setData(json);
      }
    } catch (err: unknown) {
      console.error("Refresh error:", err);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      try {
        const sessionRes = await fetch("/api/auth/session", { cache: "no-store" });
        if (sessionRes.ok && active) {
          const s = (await sessionRes.json()) as {
            authRequired?: boolean;
            authenticated?: boolean;
          };
          setAuthRequired(Boolean(s.authRequired));
          if (!s.authenticated) {
            setNeedsAuth(true);
            setLoading(false);
            return;
          }
        }
        const res = await fetch("/api/dashboard/stats", { cache: "no-store" });
        if (res.status === 401 && active) {
          setNeedsAuth(true);
          return;
        }
        if (res.ok && active) {
          const json: DashboardData = await res.json();
          setNeedsAuth(false);
          setData(json);
        }
      } catch (err: unknown) {
        console.error("Dashboard fetch error:", err);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadInitial();
    const timer = setInterval(() => void refreshData(), 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [refreshData]);

  async function handleToggleKillSwitch() {
    if (!data) return;
    const nextState = !data.killSwitchActive;
    try {
      const res = await fetch("/api/settings/kill-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: nextState }),
      });
      if (res.ok) {
        setData({ ...data, killSwitchActive: nextState });
        showToast(
          nextState ? "error" : "success",
          nextState
            ? "Emergency Kill Switch Activated: Outgoing DMs halted."
            : "Kill Switch Deactivated: Normal operations resumed.",
        );
      }
    } catch {
      showToast("error", "Failed to update kill switch");
    }
  }

  async function handleDrainQueue() {
    setIsDraining(true);
    try {
      const res = await fetch("/api/worker/drain", { method: "POST" });
      const result = await res.json();
      if (res.ok) {
        showToast(
          "success",
          `Queue batch drained: ${result.sent} sent, ${result.delayed} delayed, ${result.unknown} safe-halted.`,
        );
        void refreshData();
      } else {
        showToast("error", result.error || "Failed to drain queue");
      }
    } catch (err: unknown) {
      showToast("error", err instanceof Error ? err.message : "Error draining queue");
    } finally {
      setIsDraining(false);
    }
  }

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    setNeedsAuth(true);
    setData(null);
  }

  return {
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
  };
}
