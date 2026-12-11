# Handover: Club Circuit Core (VibeOps to Cursor)

Owner: Nathan Rubinsztejn (nathanru@etoro.com). Last VibeOps app version: v411.

## Run it
```bash
cp .env.example .env.local     # then set DEV_USER_EMAIL=you@etoro.com (leave messaging empty)
npm run dev                    # http://localhost:4747
```
- Node 24+. No packages to install, no build step.
- `server.js` serves `apps/club-circuit-core/` directly (or `public/index.html` if one exists).
- Locally it injects a `window.vibeops` stand-in (browser localStorage) and answers `/.auth/me` with `DEV_USER_EMAIL`. Deployed (`PORT=5000`) both are off; the platform provides them.
- Shared data goes to `./data/state.json` (git-ignored). Delete it to start empty.
- First start with an empty team: the owner and the signed-in user become Admins.
- Sample data exists only in the VibeOps preview. Locally the app starts empty, like production.

## Architecture
- Browser: ES modules in `apps/club-circuit-core/` (`main.js` router; `store.js` state and migrations; `remote.js` sync; `pages/*` screens; `auth.js` roles).
- Server: `server.js` + `sync.js`. Routes: `/health`, `GET /api/state?since=N`, `POST /api/ops`, `GET /api/status`, `POST /api/send`.
- The page sends small ops every ~400 ms after a change and polls every 5 s. Same-record conflicts: last save wins.
- Roles: Admin and Ops write; everyone else read-only; only Admins change Admins (server-enforced). Identity from Easy Auth headers.
- `remote.js` and `sync.js` duplicate the op logic: change both together.
- One JSON file, no history, one backup (`state.bak.json`, max every 10 min). Run a single replica.

## Environment variables (names only; values never in git)
| Name | Use |
|---|---|
| `MESSAGING_LIVE` | `true` to really send; anything else = "Not sent" |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION` (opt., default v21.0) | WhatsApp Cloud API |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | SMS |
| `DATA_DIR`, `DEV_USER_EMAIL` | local only |
| `PORT`, `HOST` | 4747 locally, 5000 / 0.0.0.0 deployed |

Secrets currently have **no values** in VibeOps; get them from their owners (Meta, Twilio) and store them in your secret store / the project Key Vault.

## Deploying outside the VibeOps Publish button
- `Dockerfile` (approved base image, non-root, port 5000), `.dockerignore`, `infra-manifest.json` (keyvault only), `/health` are all in place.
- Mount a persistent volume at `/data`, run max 1 replica, put Easy Auth (Entra) in front, inject the secrets as env vars.
- If you need VibeOps to host it, push the repo into the VibeOps project (someone with Publish rights must press Publish).

## Known limitations
- WhatsApp: free text only within 24 h of the guest's last message, otherwise a Meta template is needed. SMS-fallback rule is stored, not automatic. Email not connected. No delivery receipts.
- Connections listed in `PROJECT-CONTEXT.md` (salesforce-prod, databricks, sharepoint, onedrive) are not used by any code.
- Rate limit 300 requests/min per user. Selected event/day and the simulated clock are per browser.
- Untested outside VibeOps: the local run path was added in this handover. Smoke test it first (sign in, add a guest, reload, open a second browser).
