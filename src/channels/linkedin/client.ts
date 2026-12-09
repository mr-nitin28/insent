/**
 * Typed HTTP client for LinkedIn OAuth 2.0 and Community Management REST APIs.
 */

import { env } from "@/config/env";
import { linkedinFetch } from "./http";
import type {
  LinkedInCommentObject,
  LinkedInOrganization,
  LinkedInPostElement,
  LinkedInTokenResponse,
  LinkedInUserInfo,
} from "./types";

const REDIRECT_PATH = "/api/oauth/linkedin/callback";

interface OrganizationAclElement {
  organization?: string;
}

interface OrganizationEntity {
  id?: number;
  localizedName?: string;
  vanityName?: string;
}

export const linkedinClient = {
  buildAuthorizeUrl(state: string): string {
    const scopes = env.LINKEDIN_OAUTH_SCOPES.split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(" ");

    const params = new URLSearchParams({
      response_type: "code",
      client_id: env.LINKEDIN_CLIENT_ID ?? "",
      redirect_uri: `${env.NEXT_PUBLIC_APP_URL}${REDIRECT_PATH}`,
      state,
      scope: scopes,
    });
    return `https://www.linkedin.com/oauth/v2/authorize?${params.toString()}`;
  },

  async exchangeCodeForTokens(code: string): Promise<LinkedInTokenResponse> {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: env.LINKEDIN_CLIENT_ID ?? "",
      client_secret: env.LINKEDIN_CLIENT_SECRET ?? "",
      redirect_uri: `${env.NEXT_PUBLIC_APP_URL}${REDIRECT_PATH}`,
    }).toString();

    return linkedinFetch<LinkedInTokenResponse>("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      includeVersionHeaders: false,
    });
  },

  async refreshAccessToken(refreshToken: string): Promise<LinkedInTokenResponse> {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: env.LINKEDIN_CLIENT_ID ?? "",
      client_secret: env.LINKEDIN_CLIENT_SECRET ?? "",
    }).toString();

    return linkedinFetch<LinkedInTokenResponse>("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      includeVersionHeaders: false,
    });
  },

  async fetchUserInfo(accessToken: string): Promise<LinkedInUserInfo> {
    return linkedinFetch<LinkedInUserInfo>("https://api.linkedin.com/v2/userinfo", {
      accessToken,
      includeVersionHeaders: false,
    });
  },

  async fetchAdminOrganizations(accessToken: string): Promise<LinkedInOrganization[]> {
    const acls = await linkedinFetch<{ elements?: OrganizationAclElement[] }>(
      "https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED",
      {
        accessToken,
        headers: { "X-RestLi-Method": "FINDER" },
      },
    );

    const orgUrns = (acls.elements ?? [])
      .map((el) => el.organization)
      .filter((u): u is string => Boolean(u));

    const results: LinkedInOrganization[] = [];
    for (const urn of orgUrns.slice(0, 20)) {
      const id = urn.split(":").pop() ?? urn;
      try {
        const org = await linkedinFetch<OrganizationEntity>(
          `https://api.linkedin.com/rest/organizations/${encodeURIComponent(id)}`,
          { accessToken },
        );
        results.push({
          id,
          urn,
          localizedName: org.localizedName ?? `Organization ${id}`,
          vanityName: org.vanityName,
        });
      } catch {
        results.push({
          id,
          urn,
          localizedName: `Organization ${id}`,
        });
      }
    }
    return results;
  },

  async subscribeOrgNotifications(
    orgUrn: string,
    personUrn: string,
    accessToken: string,
  ): Promise<void> {
    const appId = env.LINKEDIN_CLIENT_ID ?? "";
    const devAppUrn = `urn:li:developerApplication:${appId}`;
    const key =
      `(developerApplication:${encodeURIComponent(devAppUrn)},` +
      `user:${encodeURIComponent(personUrn)},` +
      `entity:${encodeURIComponent(orgUrn)},` +
      `eventType:ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS)`;

    await linkedinFetch<unknown>(`https://api.linkedin.com/rest/eventSubscriptions/${key}`, {
      method: "PUT",
      accessToken,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        webhook: `${env.NEXT_PUBLIC_APP_URL}/api/webhooks/linkedin`,
      }),
    });
  },

  async fetchOrganizationPosts(
    orgUrn: string,
    accessToken: string,
    count = 24,
    start = 0,
  ): Promise<{ elements: LinkedInPostElement[] }> {
    const params = new URLSearchParams({
      q: "author",
      author: orgUrn,
      count: String(Math.min(Math.max(count, 1), 50)),
      start: String(Math.max(start, 0)),
      sortBy: "LAST_MODIFIED",
    });

    return linkedinFetch<{ elements: LinkedInPostElement[] }>(
      `https://api.linkedin.com/rest/posts?${params.toString()}`,
      {
        accessToken,
        headers: { "X-RestLi-Method": "FINDER" },
      },
    );
  },

  async fetchComment(
    targetUrn: string,
    commentUrn: string,
    accessToken: string,
  ): Promise<LinkedInCommentObject> {
    const url =
      `https://api.linkedin.com/rest/socialActions/${encodeURIComponent(targetUrn)}` +
      `/comments/${encodeURIComponent(commentUrn)}`;
    return linkedinFetch<LinkedInCommentObject>(url, { accessToken });
  },

  async replyToComment(params: {
    postUrn: string;
    actorUrn: string;
    text: string;
    parentCommentUrn?: string | null;
    accessToken: string;
  }): Promise<{ id?: string; entity?: string }> {
    const payload: Record<string, unknown> = {
      actor: params.actorUrn,
      object: params.postUrn,
      message: { text: params.text },
    };
    if (params.parentCommentUrn) {
      payload.parentComment = params.parentCommentUrn;
    }

    return linkedinFetch<{ id?: string; entity?: string }>(
      `https://api.linkedin.com/rest/socialActions/${encodeURIComponent(params.postUrn)}/comments`,
      {
        method: "POST",
        accessToken: params.accessToken,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
  },
};
