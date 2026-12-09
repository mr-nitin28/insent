# LinkedIn Community Management API & Compliance Notes

This document captures verified specifications and compliance boundaries for the **LinkedIn Channel Adapter** (`src/channels/linkedin/`) inside INSENT.

---

## 1. LinkedIn Developer Portal Setup

1. Create an app in the [LinkedIn Developer Portal](https://developer.linkedin.com/).
2. Request access to the **Community Management API** product (for Company Page posts, comments, and webhook notifications) plus **Sign In with LinkedIn using OpenID Connect**.
3. Configure Authorized Redirect URI:
   ```text
   https://your-domain.com/api/oauth/linkedin/callback
   ```
4. Configure Webhook Endpoint URL:
   ```text
   https://your-domain.com/api/webhooks/linkedin
   ```
   - `GET` requests validate ownership using `challengeCode` -> `HMAC-SHA256(challengeCode, LINKEDIN_CLIENT_SECRET)` lowercase hex within 3 seconds.
   - `POST` requests verify `X-LI-Signature` computed over `"hmacsha256=" + rawBody`.
5. Set Environment Variables:
   - `LINKEDIN_CLIENT_ID`
   - `LINKEDIN_CLIENT_SECRET`
   - `LINKEDIN_API_VERSION` (format `YYYYMM`, e.g. `202610`)

---

## 2. OAuth 2.0 Scopes & Token Lifecycle

- **Default OAuth Scopes (`LINKEDIN_OAUTH_SCOPES`):**
  `openid profile rw_organization_admin r_organization_social w_organization_social r_organization_social_feed w_organization_social_feed`
- **Access Token TTL:** 60 days (`5,184,000` seconds).
- **Refresh Token TTL:** 365 days (for approved Community Management / Marketing apps). Refreshing issues a fresh 60-day access token while retaining the original 365-day refresh expiry.
- Both tokens are encrypted at rest with AES-256-GCM via `src/lib/crypto.ts`.

---

## 3. Comments, Thread Follow-Ups & Messaging Boundaries

1. **Instant Nested Comment Replies (100% Official Automated):**
   - Triggered by `ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS` (`action === "COMMENT"` on PUBLIC Company Page posts).
   - Dispatched via `POST https://api.linkedin.com/rest/socialActions/{encodedPostUrn}/comments` with `parentComment: urn:li:comment:(...)` and headers `LinkedIn-Version` + `X-Restli-Protocol-Version: 2.0.0`.
   - Supports multi-turn nested replies (`trigger_type: "comment_reply"`).
2. **Direct Messages & Section 8.2 Compliance:**
   - LinkedIn User Agreement **Section 8.2** strictly prohibits browser extensions, session cookies (`li_at`), DOM scraping, or unauthorized DM bots.
   - LinkedIn provides no open self-service API to auto-send 1:1 DMs, and partner Messaging APIs enforce the **Active Human Intent (Draft) Rule**.
   - INSENT handles DM follow-ups via **1-Click DM Follow-Up Copilot (`hitl_dm_copilot`)**: scheduled follow-up sequences (`+2h`, `+24h`, `+72h`) auto-cancel if the prospect clicks `/r/[code]`, replies, or converts, and surface ready-to-send Spintax drafts for 1-click operator dispatch (with an extensible `PartnerApiTransport` hook).

---

## 4. Rate Limits & 24-Hour Data Retention

- **Hourly & Daily UTC Caps:** Defaults to `30/hour` and `150/day` (resetting at `00:00 UTC`), plus automatic `HTTP 429` `Retry-After` backoff.
- **24-Hour PII Purge:** LinkedIn Developer Terms cap member profile caching at 24 hours. `retentionService.purgeExpiredCommentData()` automatically scrubs LinkedIn `commenter_id`, `commenter_username`, `comment_text`, `actor_urn`, and expired follow-up drafts after 24 hours while retaining anonymized click and conversion metrics.
