/**
 * Meta Graph API HTTP host & error response parsing helpers.
 */

import { env } from "@/config/env";
import { MetaApiError, type RawMetaErrorPayload } from "./types";

export function getGraphUrl(endpoint: string, token?: string): string {
  const version = env.META_GRAPH_API_VERSION;
  const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const host =
    token && token.startsWith("EAA") ? "https://graph.facebook.com" : "https://graph.instagram.com";
  return `${host}/${version}${cleanEndpoint}`;
}

export async function handleMetaResponse<T>(res: Response, callContext: string): Promise<T> {
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    const errorObj = (json as RawMetaErrorPayload)?.error;
    const message = errorObj?.message ?? `Meta API ${res.status}: ${res.statusText}`;
    const code = errorObj?.code;
    const subcode = errorObj?.error_subcode;
    console.error(
      JSON.stringify({
        event: "meta_api_error",
        context: callContext,
        status: res.status,
        code,
        subcode,
        message,
      }),
    );
    throw new MetaApiError(
      message,
      res.status,
      code,
      subcode,
      errorObj?.type,
      errorObj?.fbtrace_id,
    );
  }
  return json as T;
}
