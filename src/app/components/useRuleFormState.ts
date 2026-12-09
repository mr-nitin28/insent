"use client";

import { useState } from "react";
import type {
  DashboardAccount,
  DashboardRule,
  FollowupSequenceData,
  ScopeType,
  TriggerType,
  MediaSnapshotItem,
  QuickReplyOption,
} from "./types";

export function useRuleFormState(
  accounts: DashboardAccount[],
  initialRule: DashboardRule | null,
  onRuleSaved: (isEdit: boolean) => void,
  onClose: () => void,
  sequences: FollowupSequenceData[] = [],
) {
  const isEdit = Boolean(initialRule);
  const [accountId, setAccountId] = useState(initialRule?.account_id ?? accounts[0]?.id ?? "");
  const [name, setName] = useState(initialRule?.name ?? "");
  const [priority, setPriority] = useState(String(initialRule?.priority ?? 1));
  const [matchMode, setMatchMode] = useState<"exact" | "whole_word" | "contains">(
    initialRule?.match_mode ?? "whole_word",
  );
  const [triggerType, setTriggerType] = useState<TriggerType>(
    initialRule?.trigger_type ?? "comment",
  );
  const [keywords, setKeywords] = useState<string[]>(initialRule?.keywords ?? ["guide", "link"]);
  const [excludeKeywords, setExcludeKeywords] = useState<string[]>(
    initialRule?.exclude_keywords ?? [],
  );
  const [catchAll, setCatchAll] = useState<boolean>(Boolean(initialRule?.catch_all));
  const [scopeType, setScopeType] = useState<ScopeType>(initialRule?.scope_type ?? "specific");
  const [selectedMedia, setSelectedMedia] = useState<MediaSnapshotItem[]>(
    initialRule?.target_media_snapshot ??
      (initialRule?.post_scope ? [{ id: initialRule.post_scope }] : []),
  );
  const [destinationRef, setDestinationRef] = useState(
    initialRule?.destination_ref ?? "https://yourlink.com/offer",
  );
  const [messageTemplate, setMessageTemplate] = useState(
    initialRule?.message_template ?? "{Hey|Hi|Hello} @{username}! Here is your link: {link}",
  );
  const [publicReply, setPublicReply] = useState(
    initialRule?.public_reply_template ?? "Sent to your DMs! Check message requests ✨",
  );
  const [followGateEnabled, setFollowGateEnabled] = useState(
    Boolean(initialRule?.follow_gate_enabled),
  );
  const [followGateMessage, setFollowGateMessage] = useState(
    initialRule?.follow_gate_message ??
      "Hey @{username}! Follow our page and tap below to unlock your link.",
  );
  const [delaySeconds, setDelaySeconds] = useState(String(initialRule?.delay_seconds ?? 0));
  const [quickReplies, setQuickReplies] = useState<QuickReplyOption[]>(
    initialRule?.quick_replies ?? [],
  );
  const [followupSequenceId, setFollowupSequenceId] = useState(
    initialRule?.followup_sequence_id ?? "",
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentAccountId =
    (accountId && accounts.some((a) => a.id === accountId) ? accountId : accounts[0]?.id) || "";
  const currentAccount = accounts.find((a) => a.id === currentAccountId);
  const accountPlatform: "instagram" | "linkedin" =
    currentAccount?.platform === "linkedin" ? "linkedin" : "instagram";
  const accountSequences = sequences.filter((s) => s.account_id === currentAccountId);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!currentAccountId) return setError("Please connect an account first");
    if (keywords.length === 0 && !catchAll) {
      return setError("Please add at least one trigger keyword or enable Catch-All");
    }

    const effectiveScope: ScopeType =
      triggerType === "dm" ? "all" : triggerType === "story_reply" ? "story" : scopeType;

    if (
      triggerType !== "dm" &&
      triggerType !== "story_reply" &&
      (effectiveScope === "specific" || effectiveScope === "story") &&
      selectedMedia.length === 0
    ) {
      return setError("Please select at least one post, or switch target scope.");
    }

    const finalName = name.trim() || `Auto Reply (${keywords.slice(0, 2).join(", ") || "All"})`;
    setLoading(true);
    try {
      const payload = {
        accountId: currentAccountId,
        name: finalName,
        priority: Number(priority) || 1,
        matchMode,
        triggerType,
        keywords,
        excludeKeywords,
        catchAll,
        scopeType: effectiveScope,
        targetMediaIds: selectedMedia.map((m) => m.id),
        targetMediaSnapshot: selectedMedia,
        destinationRef: destinationRef.trim(),
        messageTemplate: messageTemplate.trim(),
        publicReplyTemplate:
          accountPlatform === "instagram" && triggerType === "comment"
            ? publicReply.trim() || null
            : null,
        quickReplies: accountPlatform === "instagram" ? quickReplies : [],
        followGateEnabled: accountPlatform === "instagram" ? followGateEnabled : false,
        followGateMessage:
          accountPlatform === "instagram" && followGateEnabled ? followGateMessage.trim() : null,
        delaySeconds: Number(delaySeconds) || 0,
        followupSequenceId: followupSequenceId || null,
      };

      const url = initialRule ? `/api/automations/${initialRule.id}` : "/api/automations";
      const res = await fetch(url, {
        method: initialRule ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save rule");

      onRuleSaved(isEdit);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return {
    isEdit,
    currentAccountId,
    currentAccount,
    accountPlatform,
    accountSequences,
    name,
    priority,
    matchMode,
    triggerType,
    keywords,
    excludeKeywords,
    catchAll,
    scopeType,
    selectedMedia,
    destinationRef,
    messageTemplate,
    publicReply,
    followGateEnabled,
    followGateMessage,
    delaySeconds,
    quickReplies,
    followupSequenceId,
    loading,
    error,
    setAccountId,
    setName,
    setPriority,
    setMatchMode,
    setTriggerType,
    setKeywords,
    setExcludeKeywords,
    setCatchAll,
    setScopeType,
    setSelectedMedia,
    setDestinationRef,
    setMessageTemplate,
    setPublicReply,
    setFollowGateEnabled,
    setFollowGateMessage,
    setDelaySeconds,
    setQuickReplies,
    setFollowupSequenceId,
    handleSubmit,
  };
}
