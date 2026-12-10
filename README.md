# INSENT — Multi-Channel Social Automation Platform (Instagram & LinkedIn)

<div align="center">

[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue.svg?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Next.js](<https://img.shields.io/badge/Next.js-16.2_(App_Router)-black.svg?style=flat-square&logo=next.js>)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.2-61dafb.svg?style=flat-square&logo=react)](https://react.dev/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_RLS-3ECF8E.svg?style=flat-square&logo=supabase)](https://supabase.com/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4.0-38B2AC.svg?style=flat-square&logo=tailwind-css)](https://tailwindcss.com/)
[![Vitest](https://img.shields.io/badge/Tests-117%20Passing-brightgreen.svg?style=flat-square&logo=vitest)](vitest.config.ts)
[![Meta Graph API](https://img.shields.io/badge/Meta_Graph_API-v22.0-0081FB.svg?style=flat-square&logo=meta)](https://developers.facebook.com/docs/instagram-platform)
[![LinkedIn API](https://img.shields.io/badge/LinkedIn_API-202610-0A66C2.svg?style=flat-square&logo=linkedin)](docs/LINKEDIN_API_NOTES.md)
[![License](https://img.shields.io/badge/License-MIT-purple.svg?style=flat-square)](LICENSE)

**A fast, compliant, multi-channel engagement and follow-up automation engine for Instagram and LinkedIn.**  
Turns comments, story replies, and threads into instant replies, tracked shortlinks, multi-step follow-up sequences, and measurable conversions—with **$0 Redis / BullMQ cost**.

[How It Works](#-how-it-works-in-plain-english) •
[Features](#-core-features) •
[Quickstart](#-15-minute-local-quickstart) •
[Platform Compliance](#-platform-rules--anti-ban-guardrails) •
[Live Setup](#-production-app-setup) •
[Documentation](#-in-depth-documentation)

</div>

---

## 💡 What is INSENT?

**INSENT** is an open-architecture social engagement platform built for creators, B2B teams, agencies, e-commerce brands, and SaaS companies. Instead of running brittle browser extensions or expensive background worker clusters, INSENT runs entirely on **Next.js App Router + Supabase PostgreSQL**:

- **Instagram Automation:** Automatically replies to Post/Reel Comments, Story Replies, Live Comments, and DMs with personalized Spintax messages, Follow-to-Unlock gates, and Quick Replies.
- **LinkedIn Automation (Company Pages):** Uses LinkedIn's official **Community Management API** for instant (`< 1.5s`) nested comment replies, multi-turn thread follow-ups, conditional **Follow-Up Sequences**, and a **1-Click DM Follow-Up Copilot**.
- **$0 Idle Infrastructure:** Powered by PostgreSQL `FOR UPDATE SKIP LOCKED` queues—no Redis, no BullMQ, no always-on workers.
- **Multi-Tenant & Secure by Default:** AES-256-GCM encrypted access/refresh tokens at rest, HMAC-verified webhooks, and PostgreSQL Row-Level Security (RLS) on every table.
- **Full-Funnel Link Attribution:** Built-in `/r/[code]` shortlinks with preview-bot filtering, click tracking, automatic follow-up cancellation on click/conversion, and conversion attribution.

---

## 🧭 How It Works in Plain English

When someone engages on your **Instagram** or **LinkedIn** post, INSENT follows a fast 4-step pipeline:

1. **Instant Capture (`< 150ms`):** Meta or LinkedIn sends a signed webhook to `/api/webhooks/instagram` or `/api/webhooks/linkedin`. INSENT verifies the signature, drops bot/self loops, matches your keyword rules in memory, saves the run idempotently, and returns `HTTP 200` immediately.
2. **Instant Reply (`< 1.5s`):** Next.js `after()` triggers the queue worker (`SKIP LOCKED`) right away:
   - **On Instagram:** Sends a private DM (plus optional public comment reply).
   - **On LinkedIn:** Posts a nested comment reply directly in the thread with a unique `/r/[code]` tracked link.
3. **Smart Multi-Step Follow-Ups (Optional):** If you attach a **Follow-Up Sequence** to a rule, INSENT schedules follow-up steps (`+2h`, `+24h`, etc.).
   - If the prospect **clicks your link**, **replies**, or **converts**, pending follow-ups cancel automatically.
   - If they haven't clicked yet, INSENT either posts a thread follow-up (`comment_reply`), notifies your CRM (`outbound_webhook`), or prepares a personalized draft in your **1-Click DM Copilot** (`hitl_dm_copilot`).
4. **Click & Conversion Tracking:** Every `/r/[code]` click ignores social crawlers (`LinkedInBot`, `facebookexternalhit`, `Googlebot`, etc.), hashes IPs with SHA-256, logs clicks, and attributes downstream conversions.

```
┌────────────────────────────────────────────────────────────────────────────┐
│  1. WEBHOOK INGESTION (Next.js Edge/Node)                                  │
│     • Instagram: X-Hub-Signature-256  |  LinkedIn: X-LI-Signature / GET    │
│     • Drop likes, shares, self-comments & bot loops                        │
│     • Pure in-memory keyword match -> Idempotent DB insert -> 200 OK       │
└───────────────────────────────────┬────────────────────────────────────────┘
                                    │ Non-blocking after() + Cron fallback
                                    ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  2. ATOMIC QUEUE ENGINE (Supabase PostgreSQL — Zero Redis)                 │
│     • claim_pending_runs() & claim_due_followups() [FOR UPDATE SKIP LOCKED]│
│     • reap_stuck_runs() & reap_stuck_followups()   [Orphan lease sweeper]  │
└───────────────────────────────────┬────────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  3. CHANNEL DISPATCH & FOLLOW-UP COPILOT                                   │
│     • Kill switch + Hourly & Daily UTC rate-limit guards                   │
│     • Spintax randomization + /r/[code] tracked link generation            │
│     • IG: Private DM + optional Public Reply                               │
│     • LinkedIn: Nested Comment Reply + Follow-Up Sequences / 1-Click Copilot│
└───────────────────────────────────┬────────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  4. CLICK ATTRIBUTION & AUTO-STOP ENGINE                                   │
│     • Human click on /r/[code] -> Bot filter -> 302 redirect               │
│     • Auto-cancels pending follow-ups on link click, reply, or conversion  │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## ⚡ Core Features

### 1. Instagram & LinkedIn Under One Roof

| Capability              | Instagram                                        | LinkedIn Company Pages                                              |
| :---------------------- | :----------------------------------------------- | :------------------------------------------------------------------ |
| **Triggers**            | Post/Reel Comment, Story Reply, DM, Live Comment | Post Comment, Nested Thread Reply (`comment_reply`)                 |
| **Primary Response**    | Private DM + optional Public Reply               | Instant Nested Comment Reply (`parentComment` URN)                  |
| **Targeting Scopes**    | Specific Post/Reel, Story, Next Post, All Posts  | Specific Post (Post Picker or pasted URL/URN), Next Post, All Posts |
| **Extras**              | Follow-to-Unlock Gate, IG Quick Replies          | Multi-Step Follow-Up Sequences, 1-Click DM Copilot                  |
| **Rate Caps (Default)** | `600/hour`                                       | `30/hour` & `150/day` (UTC reset)                                   |
| **PII Auto-Scrub**      | `30 days` (configurable)                         | `24 hours` (enforced for LinkedIn member data)                      |

### 2. Multi-Step Follow-Up Sequences & 1-Click DM Copilot

Build 1–4 step follow-up workflows in the dashboard without leaving INSENT:

- **Conditional Triggers:** Run steps `always`, `if_no_click`, `if_clicked`, or `if_no_reply`.
- **Auto-Stop Protection:** Automatically cancels active follow-ups (`cancelled_clicked`, `cancelled_replied`, `cancelled_converted`) the moment a prospect engages.
- **Action Modes:**
  - **1-Click DM Copilot (`hitl_dm_copilot`):** Prepares personalized Spintax drafts with tracked links inside your dashboard queue. Click **Copy & Open LinkedIn**, send safely as a human, and click **Mark Sent** to advance to the next step.
  - **Nested Comment Follow-Up (`comment_reply`):** Replies automatically inside the LinkedIn comment thread.
  - **CRM / Slack Webhook (`outbound_webhook`):** Sends HMAC-signed `followup.ready` / `followup.sent` payloads to Zapier, Make, n8n, or Slack.

### 3. Crash-Resilient State Machine & Zero-Redis Queue

- **Run Lifecycle:** `pending` → `sending` → `sent` | `skipped` | `failed` | `unknown_delivery`.
- **No Double-DM / Double-Reply Storms:** Timeouts, `5xx` responses, and ambiguous errors transition to `unknown_delivery` and are **never auto-retried**.
- **Emergency Kill Switch:** Halts all Instagram DMs, LinkedIn comment replies, and scheduled follow-ups immediately.
- **Orphan Reapers:** Stuck leases (`> 5m`) are swept safely via `reap_stuck_runs` and `reap_stuck_followups`.

### 4. Built-in Shortlinks & Dry-Run Sandbox

- **`/r/[code]` Redirector:** Bot-filtered click tracking (`LinkedInBot`, `facebookexternalhit`, `Twitterbot`, `Googlebot`, etc. are ignored) + `POST /api/conversions` revenue attribution.
- **Dry-Run Rule Sandbox:** Test Instagram and LinkedIn keyword rules, match modes (`exact`, `whole_word`, `contains`), negative keywords, and character limits (`1000` IG / `1250` LinkedIn) with zero external API calls.

---

## 🛡️ Platform Rules & Anti-Ban Guardrails

### LinkedIn Compliance (Section 8.2 & Developer Terms)

- **Zero Scraping or Session Cookies:** INSENT never stores `li_at` cookies, injects browser extensions, or automates DOM clicks—only official LinkedIn OAuth 2.0 and versioned `/rest/*` Community Management APIs (`LinkedIn-Version: YYYYMM`) are used.
- **Why 1-Click DM Copilot Instead of Silent DM Bots?** LinkedIn User Agreement **Section 8.2** bans unauthorized automated DM bots, and official partner Messaging APIs enforce the **Active Human Intent (Draft) Rule**. 1-Click Copilot gives you speed and personalization while keeping every DM 100% policy-safe.
- **24-Hour LinkedIn PII Scrub:** LinkedIn Developer Terms cap caching of member profile metadata at 24 hours. `retentionService` scrubs LinkedIn `commenter_id`, `commenter_username`, `comment_text`, `actor_urn`, and expired follow-up drafts after 24 hours while keeping anonymized analytics intact.
- **Conservative Daily UTC Quota:** Enforces both hourly caps (`30/hr`) and UTC-midnight-resetting daily caps (`150/day`), plus `HTTP 429` `Retry-After` backoff.

### Meta / Instagram Compliance

- **6.5-Day Private Reply Ceiling:** Automatically skips comments older than `561,600` seconds (6.5 days) to stay safely inside Meta's 7-day window.
- **Spintax & Loop Guards:** Randomizes `{Hey|Hi|Hello}` phrasing and drops self-comments and non-top-level comment replies.

---

## 📁 Project Directory Structure

```
insent/
├── .github/workflows/       # CI pipeline & 5-minute fallback cron
├── docs/
│   ├── LINKEDIN_API_NOTES.md # LinkedIn Community Management API & compliance specs
│   ├── META_API_NOTES.md     # Meta Graph API v22 baseline notes
│   ├── ARCHITECTURE.md       # System design, boundaries & state machine
│   ├── ADAPTING.md           # Adapting INSENT to any business model
│   └── RUNBOOK.md            # Incident triage, kill switches & recovery
├── scripts/
│   ├── check-dependencies.ts # Enforces pure core, 0 cycles, <250 lines/file
│   ├── simulate-webhook.ts   # Offline Instagram pipeline simulator
│   ├── simulate-linkedin-webhook.ts # Offline LinkedIn & follow-up simulator
│   └── seed.ts               # Seeds demo workspace, rules & runs
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── accounts/     # Channel connection, LinkedIn org picker & content picker
│   │   │   ├── automations/  # Rule CRUD & Dry-Run Sandbox tester
│   │   │   ├── cron/         # Queue drain, multi-channel token refresh & 24h/30d PII scrub
│   │   │   ├── followups/    # Follow-up sequences CRUD & 1-Click Copilot endpoints
│   │   │   ├── oauth/        # Instagram OAuth & LinkedIn OAuth (/oauth/linkedin/*)
│   │   │   ├── webhooks/     # /webhooks/instagram & /webhooks/linkedin
│   │   │   └── worker/       # Queue & follow-up drain endpoints
│   │   ├── components/       # Channel-aware dashboard, Sequence Builder & Copilot UI
│   │   └── r/[code]/         # Bot-filtered shortlink redirector
│   ├── channels/
│   │   ├── instagram/        # Meta Graph API adapter
│   │   ├── linkedin/         # LinkedIn Community Management adapter & DM transport
│   │   └── registry.ts       # Pluggable channel registry
│   ├── config/               # business.config.ts & env.ts
│   ├── core/                 # 100% pure domain logic (rules, matching, followups, capabilities)
│   ├── destinations/         # Destination URL providers
│   ├── lib/                  # Auth, AES-256-GCM crypto, Supabase & schema fallback helpers
│   └── modules/              # Services: accounts, automations, followups, links, retention, worker
├── supabase/migrations/      # 0001 through 0007 (RLS, SKIP LOCKED queues, follow-ups)
└── tests/                    # 22 unit, integration, RLS security & system QA suites (117 tests)
```

---

## 🚀 15-Minute Local Quickstart

### Prerequisites

- **Node.js:** `>= 20.0.0`
- **Package Manager:** `pnpm` (`npm install -g pnpm`)
- **Database:** A free [Supabase](https://supabase.com) project

### Step 1: Clone & Install

```bash
git clone https://github.com/mr-nitin28/insent.git
cd insent
pnpm install
```

### Step 2: Configure Environment Variables

Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

Fill in `.env.local`:

```env
NODE_ENV=development
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Security (generate 64 hex chars: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
TOKEN_ENCRYPTION_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
INTERNAL_CRON_SECRET=your_internal_cron_secret

# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

# Meta Instagram Graph API
META_GRAPH_API_VERSION=v22.0
INSTAGRAM_APP_ID=your_instagram_app_id
INSTAGRAM_APP_SECRET=your_instagram_app_secret
INSTAGRAM_WEBHOOK_VERIFY_TOKEN=your_custom_webhook_verify_token

# LinkedIn Community Management API (Optional — only needed for live LinkedIn OAuth/webhooks)
LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=
LINKEDIN_API_VERSION=202610
```

### Step 3: Run Database Migrations

In your Supabase **SQL Editor**, run the migration files in order from `supabase/migrations/`:

1. `0001_init.sql`
2. `0002_links_conversions.sql`
3. `0003_perf_indexes.sql`
4. `0004_post_specific_scopes.sql`
5. `0005_engine_hardening_and_v2.sql`
6. `0006_multi_channel_linkedin_support.sql`
7. `0007_followup_sequences_and_copilot.sql`

### Step 4: Start the Dashboard & Test Without Live Credentials

```bash
pnpm dev
```

Open **[http://localhost:3000](http://localhost:3000)**:

- Click **Add Channel** → choose **Instagram** or **LinkedIn Page** → **Direct Token** → check **Offline simulation token (development testing only)** to test rule creation, follow-up sequences, and the **Dry-Run Rule Sandbox** locally.
- Run the offline simulators anytime without live Meta/LinkedIn keys:

```bash
pnpm simulate            # Instagram end-to-end pipeline simulator
pnpm simulate:linkedin   # LinkedIn challenge, X-LI-Signature & follow-up simulator
```

---

## 🚢 Production App Setup

### Instagram (Meta Developer Portal)

1. Create a Meta App (**Business** type) and add **Instagram** + **Webhooks**.
2. Set OAuth Redirect URI: `https://your-domain.com/api/oauth/callback`.
3. Set Webhook URL: `https://your-domain.com/api/webhooks/instagram` (verify token = `INSTAGRAM_WEBHOOK_VERIFY_TOKEN`, subscribe to `comments`, `messages`).
4. Request permissions: `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`.

### LinkedIn (LinkedIn Developer Portal)

1. Create an app at the [LinkedIn Developer Portal](https://developer.linkedin.com/) and enable **Sign In with LinkedIn using OpenID Connect** + **Community Management API**.
2. Set OAuth Redirect URI: `https://your-domain.com/api/oauth/linkedin/callback`.
3. Set Webhook URL: `https://your-domain.com/api/webhooks/linkedin` (LinkedIn verifies ownership via `GET ?challengeCode=...`).
4. Add `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, and `LINKEDIN_API_VERSION=202610` to your environment variables. _(See [docs/LINKEDIN_API_NOTES.md](docs/LINKEDIN_API_NOTES.md) for full details)._

---

## 🧪 Verification & Useful Commands

| Command                  | Description                                                                                       |
| :----------------------- | :------------------------------------------------------------------------------------------------ |
| `pnpm verify`            | Runs `typecheck`, `lint`, `format:check`, `check-deps`, all `117` Vitest tests, and `next build`. |
| `pnpm test`              | Runs all 22 Vitest suites (unit, integration, RLS isolation, LinkedIn & follow-up QA).            |
| `pnpm check-deps`        | Verifies zero circular deps, 100% pure `src/core/`, and `< 250` lines per file.                   |
| `pnpm simulate`          | Simulates signed Instagram webhooks end-to-end offline.                                           |
| `pnpm simulate:linkedin` | Simulates LinkedIn `challengeCode`, `X-LI-Signature`, replies & follow-up checks offline.         |
| `pnpm seed`              | Seeds local development workspace data.                                                           |

---

## 📜 In-Depth Documentation

- [LinkedIn API & Compliance Notes](docs/LINKEDIN_API_NOTES.md)
- [Meta Graph API Baseline Notes](docs/META_API_NOTES.md)
- [Architecture Specification](docs/ARCHITECTURE.md)
- [Multi-Business Adaptation Guide](docs/ADAPTING.md)
- [Operational Runbook](docs/RUNBOOK.md)
- [Repository Audit & Pitfalls](docs/AUDIT.md)
- [Future Backlog](docs/FUTURE.md)

---

## 📄 License

Distributed under the **MIT License**.
