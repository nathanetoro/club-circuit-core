# Club Circuit Core

## Project Overview

An event operations console for race weekends. Each race weekend is an **event** with its own days (including preparation days), guests, experiences, transport (vehicles, runs, flights, driver sheets), run of show, key information, checklists (tasks, packing, accreditation, deliveries), team and guest messaging. Messages are drafted from rules, approved by a person, and sent by WhatsApp or SMS through the server.

**Shared data.** In the deployed app all users of the app see the same data. `server.js` keeps it in one JSON file (`state.json`) on the platform's persistent `/data` volume. The page sends small changes (one guest, one slot, one task) and fetches other people's changes every 5 seconds, so two people editing different things do not overwrite each other. If two people change the *same* record at the same moment, the last save wins. Only Admins and Ops can write; everyone else is read-only (enforced by the server). In the preview, data stays in the browser and the app shows sample data.

**Limits.** There is no database on this platform, so this is a single file: run **one replica** (set the maximum replicas to 1 with ITOPS). There is no history or undo; the server keeps one backup copy, refreshed every 10 minutes. The page selected event/day and the "current time" are per browser, not shared.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js 24 |
| Framework | Plain JavaScript modules in the browser; Node `http` server (no packages) |
| Container | Azure Container Apps |
| Messaging | WhatsApp Cloud API (Meta) and SMS (Twilio), called by `server.js` |
| Shared data | One JSON file on the persistent `/data` volume, behind `/api/state` and `/api/ops` |

## Flow Diagram

```mermaid
flowchart LR
  U[User browser] -->|Easy Auth sign-in| S[server.js]
  S -->|serves| P[public/index.html]
  U -->|GET /api/state, POST /api/ops| S
  S -->|state.json| D[(/data volume)]
  U -->|POST /api/send| S
  S -->|WhatsApp Cloud API| W[Meta Graph API]
  S -->|SMS| T[Twilio API]
  S -->|GET /health| H[Platform probes]
```

## Project Owner

| Role | Contact |
|------|---------|
| Owning team | To be confirmed |
| Primary contact | nathanru@etoro.com (Nathan Rubinsztejn) |
| Escalation | To be confirmed |

## Guest messaging and secrets

Nothing is sent until the secrets are set under **Secrets** in VibeOps (names in `.env.example`):

- `MESSAGING_LIVE` must be `true`, otherwise the server answers "Not sent".
- WhatsApp: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`.
- SMS: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`.

Limits to know: WhatsApp only delivers free text to people who wrote to the number in the last 24 hours; anything else needs a template approved by Meta. The "SMS fallback after N minutes" setting of a rule is stored but is not automatic yet. Email is not connected.

## Local Development

### Prerequisites

- Node.js 24
- Git

### Setup

1. Clone the repository.
2. Copy the example env file (leave the values empty to keep sending off):
   ```bash
   cp .env.example .env.local
   ```
3. Set `DEV_USER_EMAIL=you@etoro.com` in `.env.local`, then start the server (it serves `apps/club-circuit-core/` directly, or `public/index.html` if present):
   ```bash
   npm run dev
   ```
See `HANDOVER.md` for the full handover notes.

The server runs at **http://localhost:4747**. Locally the shared data goes to `./data/state.json`, and you can set `DEV_USER_EMAIL` to act as a signed-in user. Platform-managed variables are set automatically when you deploy.
