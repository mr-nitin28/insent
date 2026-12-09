/**
 * Centralized LinkedIn REST HTTP helper injecting mandatory version & Restli 2.0 headers.
 */

import { env } from "@/config/env";

export class LinkedInApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly serviceErrorCode: number | undefined,
    message: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "LinkedInApiError";
  }
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
  const targetMs = Date.parse(header);
  if (!Number.isNaN(targetMs)) {
    const diff = Math.ceil((targetMs - Date.now()) / 1000);
    return diff > 0 ? diff : undefined;
  }
  return undefined;
}

export async function linkedinFetch<T>(
  url: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "DELETE";
    accessToken?: string;
    headers?: Record<string, string>;
    body?: string;
    includeVersionHeaders?: boolean;
  } = {},
): Promise<T> {
  const { method = "GET", accessToken, headers = {}, body, includeVersionHeaders = true } = options;

  const requestHeaders: Record<string, string> = {
    ...headers,
  };

  if (accessToken) {
    requestHeaders.Authorization = `Bearer ${accessToken}`;
  }
  if (includeVersionHeaders) {
    requestHeaders["LinkedIn-Version"] = env.LINKEDIN_API_VERSION;
    requestHeaders["X-Restli-Protocol-Version"] = "2.0.0";
  }

  const res = await fetch(url, {
    method,
    headers: requestHeaders,
    body,
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const retryAfter = parseRetryAfter(res.headers.get("retry-after"));
    const rawText = await res.text().catch(() => "");
    let serviceCode: number | undefined;
    let message = `LinkedIn API error (${res.status})`;
    try {
      const parsed = JSON.parse(rawText) as {
        message?: string;
        serviceErrorCode?: number;
        error_description?: string;
      };
      serviceCode = parsed.serviceErrorCode;
      message = parsed.message || parsed.error_description || message;
    } catch {
      if (rawText) message = `${message}: ${rawText.slice(0, 200)}`;
    }
    throw new LinkedInApiError(res.status, serviceCode, message, retryAfter);
  }

  const text = await res.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}
