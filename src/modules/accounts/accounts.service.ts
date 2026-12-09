/**
 * Accounts service handling credentials encryption, retrieval, token refresh lookup, and rate counts.
 */

import { supabaseAdmin } from "@/lib/supabase";
import { decryptToken, encryptToken } from "@/lib/crypto";
import type { AccountCredentials } from "@/channels/types";

export interface SocialAccountRecord {
  readonly id: string;
  readonly workspace_id: string;
  readonly platform: string;
  readonly account_id: string;
  readonly username: string;
  readonly encrypted_access_token: string;
  readonly token_iv: string;
  readonly token_auth_tag: string;
  readonly token_expires_at?: string | null;
  readonly encrypted_refresh_token?: string | null;
  readonly refresh_token_iv?: string | null;
  readonly refresh_token_auth_tag?: string | null;
  readonly account_type?: string | null;
  readonly account_metadata?: Record<string, unknown> | null;
  readonly status: "connected" | "needs_reauth" | "restricted" | "disconnected";
  readonly hourly_cap: number;
  readonly daily_cap?: number | null;
}

const BASE_COLS =
  "id, workspace_id, platform, account_id, username, encrypted_access_token, token_iv, token_auth_tag, status, hourly_cap";
const EXTENDED_COLS = `${BASE_COLS}, token_expires_at, encrypted_refresh_token, refresh_token_iv, refresh_token_auth_tag, account_type, account_metadata, daily_cap`;

function isMissingCol(err: { message?: string; code?: string } | null): boolean {
  if (!err) return false;
  return (
    Boolean(err.message?.includes("does not exist")) ||
    Boolean(err.message?.includes("schema cache")) ||
    err.code === "42703" ||
    err.code === "PGRST204"
  );
}

function mapRecordToCredentials(record: SocialAccountRecord): AccountCredentials {
  let decryptedRefreshToken: string | null = null;
  if (record.encrypted_refresh_token && record.refresh_token_iv && record.refresh_token_auth_tag) {
    try {
      decryptedRefreshToken = decryptToken({
        encryptedData: record.encrypted_refresh_token,
        iv: record.refresh_token_iv,
        authTag: record.refresh_token_auth_tag,
      });
    } catch {
      decryptedRefreshToken = null;
    }
  }
  return {
    id: record.id,
    workspaceId: record.workspace_id,
    platform: record.platform,
    accountId: record.account_id,
    username: record.username,
    decryptedAccessToken: decryptToken({
      encryptedData: record.encrypted_access_token,
      iv: record.token_iv,
      authTag: record.token_auth_tag,
    }),
    decryptedRefreshToken,
    accountType: record.account_type ?? undefined,
    accountMetadata: record.account_metadata ?? undefined,
  };
}

export const accountsService = {
  async findById(id: string): Promise<AccountCredentials | null> {
    const res = await supabaseAdmin
      .from("social_accounts")
      .select(EXTENDED_COLS)
      .eq("id", id)
      .maybeSingle();

    let row = res.data as unknown as SocialAccountRecord | null;
    let error = res.error;

    if (error && isMissingCol(error)) {
      const fb = await supabaseAdmin
        .from("social_accounts")
        .select(BASE_COLS)
        .eq("id", id)
        .maybeSingle();
      row = fb.data as unknown as SocialAccountRecord | null;
      error = fb.error;
    }

    if (error) throw new Error(`Failed to query social account: ${error.message}`);
    if (!row) return null;
    return mapRecordToCredentials(row);
  },

  async findByPlatformId(
    platform: string,
    platformAccountId: string,
  ): Promise<AccountCredentials | null> {
    const res = await supabaseAdmin
      .from("social_accounts")
      .select(EXTENDED_COLS)
      .eq("platform", platform)
      .eq("account_id", platformAccountId)
      .maybeSingle();

    let row = res.data as unknown as SocialAccountRecord | null;
    let error = res.error;

    if (error && isMissingCol(error)) {
      const fb = await supabaseAdmin
        .from("social_accounts")
        .select(BASE_COLS)
        .eq("platform", platform)
        .eq("account_id", platformAccountId)
        .maybeSingle();
      row = fb.data as unknown as SocialAccountRecord | null;
      error = fb.error;
    }

    if (error) throw new Error(`Failed to query social account: ${error.message}`);
    if (!row) return null;
    return mapRecordToCredentials(row);
  },

  async findExpiringAccounts(withinDays = 7): Promise<AccountCredentials[]> {
    const cutoff = new Date(Date.now() + withinDays * 24 * 3600 * 1000).toISOString();
    const { data, error } = await supabaseAdmin
      .from("social_accounts")
      .select(EXTENDED_COLS)
      .eq("status", "connected")
      .not("token_expires_at", "is", null)
      .lt("token_expires_at", cutoff);

    if (error || !data) return [];

    const results: AccountCredentials[] = [];
    for (const row of data as SocialAccountRecord[]) {
      try {
        results.push(mapRecordToCredentials(row));
      } catch {
        // Skip accounts whose token cannot be decrypted
      }
    }
    return results;
  },

  async countSendsInLastHour(accountId: string): Promise<number> {
    const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
    const { count, error } = await supabaseAdmin
      .from("automation_runs")
      .select("id", { count: "exact", head: true })
      .eq("account_id", accountId)
      .eq("status", "sent")
      .gte("sent_at", oneHourAgo);

    if (error) throw new Error(`Failed to count sends in last hour: ${error.message}`);
    return count ?? 0;
  },

  async countSendsToday(accountId: string): Promise<number> {
    const startOfUtcDay = new Date();
    startOfUtcDay.setUTCHours(0, 0, 0, 0);
    const { count, error } = await supabaseAdmin
      .from("automation_runs")
      .select("id", { count: "exact", head: true })
      .eq("account_id", accountId)
      .eq("status", "sent")
      .gte("sent_at", startOfUtcDay.toISOString());

    if (error) return 0;
    return count ?? 0;
  },

  async incrementDailyCounter(
    workspaceId: string,
    accountId: string,
    runs: number,
    sends: number,
    errors: number,
  ): Promise<void> {
    try {
      await supabaseAdmin.rpc("upsert_daily_counter", {
        p_workspace_id: workspaceId,
        p_account_id: accountId,
        p_runs: runs,
        p_sends: sends,
        p_errors: errors,
      });
    } catch {
      // Non-blocking counter telemetry
    }
  },

  async updateAccountStatus(
    accountId: string,
    status: "connected" | "needs_reauth" | "restricted" | "disconnected",
  ): Promise<void> {
    const { error } = await supabaseAdmin
      .from("social_accounts")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", accountId);

    if (error) throw new Error(`Failed to update account status: ${error.message}`);
  },

  async updateCredentials(
    accountId: string,
    newAccessToken: string,
    expiresIn?: number,
    options?: { newRefreshToken?: string; refreshExpiresIn?: number },
  ): Promise<void> {
    const encrypted = encryptToken(newAccessToken);
    const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;
    const payload: Record<string, unknown> = {
      encrypted_access_token: encrypted.encryptedData,
      token_iv: encrypted.iv,
      token_auth_tag: encrypted.authTag,
      token_expires_at: expiresAt,
      status: "connected",
      updated_at: new Date().toISOString(),
    };

    if (options?.newRefreshToken) {
      const encRefresh = encryptToken(options.newRefreshToken);
      payload.encrypted_refresh_token = encRefresh.encryptedData;
      payload.refresh_token_iv = encRefresh.iv;
      payload.refresh_token_auth_tag = encRefresh.authTag;
      if (options.refreshExpiresIn) {
        payload.refresh_token_expires_at = new Date(
          Date.now() + options.refreshExpiresIn * 1000,
        ).toISOString();
      }
    }

    const { error } = await supabaseAdmin
      .from("social_accounts")
      .update(payload)
      .eq("id", accountId);

    if (error) throw new Error(`Failed to update credentials: ${error.message}`);
  },
};
