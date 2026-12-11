# Project Rules

## Project Intent

Read **`PROJECT-CONTEXT.md`** at the project root before any feature work — it records the connections, tech stack, and security posture chosen at generation time. Treat those values as facts, not preferences. Do not ask the user to confirm or expand the data-source choice.

---

## azure-container-apps-standards

# Azure Container Apps Standards

All applications hosted on Azure Container Apps **must** comply with the following standards. These are mandatory requirements. They apply to **Node.js and Python** applications only — see the `platform-resource-config` rule for supported runtimes and resources.

## Dockerfile (Mandatory)

Every application repository **must** contain a `Dockerfile` at the project root. You **must** use one of the approved base images below. Always use a **multi-stage build**.

### Approved Base Images

Only the following base images are permitted. Do not use any image outside this list.

| Runtime | Builder image | Runner image | Type |
|---------|--------------|-------------|------|
| Node.js | `node:24-alpine3.22` | `node:24-alpine3.22` | Alpine |
| Python | `python:3.13-slim-trixie` | `python:3.13-slim-trixie` | Debian |

### Non-root User (Mandatory)

Use the exact command for your base image type:

- **Alpine images** (Node.js): `addgroup --system --gid 1001 appgroup && adduser --system --uid 1001 -G appgroup appuser`
- **Debian images** (Python): `groupadd --system --gid 1001 appgroup && useradd --system --uid 1001 --gid appgroup --no-create-home appuser`

### Complete Dockerfile per Runtime

#### Node.js

```dockerfile
FROM node:24-alpine3.22 AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .

FROM node:24-alpine3.22 AS runner
WORKDIR /app
RUN addgroup --system --gid 1001 appgroup && \
    adduser --system --uid 1001 -G appgroup appuser
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/ ./
USER appuser
EXPOSE 5000
ENV PORT=5000
ENV HOST=0.0.0.0
CMD ["node", "server.js"]
```

#### Python

```dockerfile
FROM python:3.13-slim-trixie AS builder
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY . .

FROM python:3.13-slim-trixie AS runner
WORKDIR /app
RUN groupadd --system --gid 1001 appgroup && \
    useradd --system --uid 1001 --gid appgroup --no-create-home appuser
COPY --from=builder /usr/local/lib/python3.13/site-packages /usr/local/lib/python3.13/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin
COPY --from=builder /app/ ./
USER appuser
EXPOSE 5000
ENV PORT=5000
ENV HOST=0.0.0.0
CMD ["gunicorn", "--bind", "0.0.0.0:5000", "app:app"]
```

### Rules (all runtimes)

- **Port 5000 is mandatory** — every application must `EXPOSE 5000` and set `ENV PORT=5000`. No other port is allowed
- **Only approved base images** — do not use any image outside the table above. Never use `:latest`
- **Non-root user is mandatory** — use the exact user creation command for your image type (Alpine or Debian)
- Copy only the built output into the runtime stage, not the entire source tree
- Set `HOST=0.0.0.0` (or equivalent for your framework) so the Container Apps ingress can reach the process
- When `db` is enabled in `infra-manifest.json`, replace the `CMD` with an `entrypoint.sh` script — see the `platform-resource-config` rule for entrypoint patterns
- **Resolve static-asset paths from `process.cwd()`, not `__dirname` / `import.meta.url`** (Node.js + `tsc`). Compiled output lives under `dist/` (the app runs `node dist/.../server.js`), but the Dockerfile copies `public/` to `<WORKDIR>/public` (i.e. `/app/public`). `join(__dirname, "..", "public")` resolves to `/app/dist/public` and fails with `ENOENT … /app/dist/public/…`. Always serve static files with `join(process.cwd(), "public")` (or `express.static(join(process.cwd(), "public"))`). If your Dockerfile copies `public/` explicitly, keep it next to the comment `# served via process.cwd() + '/public', not dist/public`.

## .dockerignore (Mandatory)

Every repository **must** have a `.dockerignore` at the project root:

```
# Version control
.git
.gitignore

# Docs / local artifacts
README.md
*.log
.DS_Store

# Node.js
node_modules
.next
dist

# Python
__pycache__
*.pyc
.venv
venv

# Env and secrets
.env
.env.local
.env*.local
*.env

# Local database
dev.db
dev.db-journal
*.db
*.db-journal
```

## Health Check Endpoint (Mandatory)

Every app **must** expose a health endpoint that returns **HTTP 200** with no authentication required.

- **Recommended path:** `/health` or `/api/health`
- **Response:** Any `200 OK` response — a JSON body like `{ "status": "ok" }` is sufficient
- The endpoint must be reachable without a token or session cookie

**Node.js (Express):**

```javascript
app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});
```

**Python (FastAPI):**

```python
@app.get("/health")
async def health():
    return {"status": "ok"}
```

**Python (Flask):**

```python
@app.route("/health")
def health():
    return {"status": "ok"}, 200
```

The Container App **must** be configured with probes:

- **Readiness probe:** `GET /health` — period 10s, failure threshold 3
- **Liveness probe:** `GET /health` — period 30s, failure threshold 5

## Image Tagging (Mandatory)

- Tag every image with the **git SHA**: `<registry>/<repo>:<git-sha>`
- **Never** use `latest` as the production tag
- Retain at least the last **3 image tags** in ACR for rollback capability

## Container Apps Configuration Standards

| Setting | Required Value |
|---------|---------------|
| Ingress | External, target port `5000` |
| Min replicas | `1` (production), `0` (staging/dev) |
| Max replicas | `10` or as agreed with ITOPS |
| CPU | `0.5` cores minimum |
| Memory | `1Gi` minimum |
| Revision mode | `Single` |
| Registry | Pull from ACR |

## Secrets in Application Code (Mandatory)

Application code must read **all** secrets and configuration from environment variables. Never fetch secrets at runtime using an SDK.

- Read secrets from `process.env` (Node.js) or `os.environ` (Python)
- Never import or call `@azure/keyvault-secrets`, `SecretClient`, or any Key Vault SDK in application code
- Never hardcode API keys, tokens, passwords, connection strings, or any secret values in source code
- The platform stores secrets in Azure Key Vault and injects them into the Container App environment before startup
- See the `platform-resource-config` rule for supported resources and platform-managed variable names
- See the `local-dev-and-migrations` rule for environment variable contract and local development setup

## README.md (Mandatory)

Every repository **must** contain a `README.md` at the project root with:

### 1. Project Overview

A short paragraph describing what the application does.

### 2. Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js 24 / Python 3.13 |
| Framework | (Express, FastAPI, etc.) |
| Container | Azure Container Apps |

### 3. Flow Diagram

A Mermaid diagram showing request flow and external dependencies.

### 4. Project Owner

| Role | Contact |
|------|---------|
| Owning team | (team name) |
| Primary contact | (email) |
| Escalation | (email) |

## Pre-Commit Checklist

- [ ] `README.md` exists with Tech Stack, Flow Diagram, and Owner sections
- [ ] `Dockerfile` exists and uses a multi-stage build with approved base images
- [ ] Runtime stage runs as a non-root user
- [ ] `.dockerignore` exists and excludes local artifacts
- [ ] `/health` or `/api/health` endpoint returns 200 with no auth
- [ ] Image tag is a git SHA, not `latest`
- [ ] Container App ingress target port is `5000`

---

## local-dev-and-migrations

# Local Development and Secrets Rule

All applications deployed via the platform must work locally without any Azure resources. See the `platform-resource-config` rule for which infrastructure resources are available and their specific setup instructions.

## ⚠️ If this project has 3rd-party connections — MCP is STEP 0

If the project includes any connection-specific rules (in `.cursor/rules/` for Cursor, or merged into `AGENTS.md` for Claude Code) or skill folders for a connection slug, it uses the VibeOps MCP server for local credentials. **Before** you run `npm run dev`, `pnpm dev`, `python manage.py runserver`, or any other dev command, you MUST follow the connection-specific rule for that slug.

For BackOffice connections specifically, see `backoffice-api-rules.mdc` STEP 0 — credentials are loaded by `node scripts/vibeops-dev.mjs <slug>`, which itself spawns `npm run dev`. **Do NOT** call `mcp_vibeops_get_credentials` from the agent surface; **do NOT** shell-export `BACKOFFICE_*=...`; **do NOT** check whether `.cursor/mcp.json` exists in the project root as a precondition (the install script writes the user-global `~/.cursor/mcp.json`, not a project-local file — the project-local file is supposed to be absent).

For Databricks (delegated) connections specifically, see `azure-databricks-delegated-connection.mdc` and the `databricks` skill — credentials are loaded the same way, by `node scripts/vibeops-dev.mjs <slug>` (which sets `DATABRICKS_*` in the dev-server child and spawns `npm run dev`). **Do NOT** call `mcp_vibeops_get_credentials` from the agent surface; **do NOT** shell-export `DATABRICKS_*=...`; **do NOT** use a Databricks PAT — the user's AAD token is the credential.

For other connection types without a dedicated rule/script:

1. Read the connection slugs from the project (check the connection-specific rules like `*-connection.mdc`, or call `mcp_vibeops_list_connections`).
2. For each connection, call `mcp_vibeops_get_credentials` with that slug.
3. Export the returned `client_id`, `client_secret`, and (when present) `tenant_id` as environment variables into the same shell you will run the dev server in.
4. Only **after** credentials are exported, start the dev server.

If env vars are missing and the dev server errors out, the fix is **always** to re-call MCP — never to add error handling, placeholder values, `.env` entries, or a "paste credentials" UI. See the connection-specific `*-connection.mdc` rule for the exact variable names to export.

### If the MCP tools are not available in this session

If you cannot see `mcp_vibeops_get_credentials` in your available tools, the VibeOps MCP server is not enabled in your IDE yet (Cursor requires a manual toggle the first time; Claude Code registers it via the installer). **Stop immediately** and show the user this exact message, then wait:

> The VibeOps MCP server is not enabled. To enable it:
>
> **Cursor:**
> 1. Open **Cursor Settings** (`Cmd+Shift+J` on Mac, `Ctrl+Shift+J` on Windows).
> 2. Go to **Tools & MCPs** (or **Features → MCP Servers**).
> 3. Find `vibeops` and toggle it **ON**.
> 4. Wait for the green dot / "Connected" status.
>
> **Claude Code:**
> 1. Run `claude mcp list` in this folder to confirm `vibeops` is registered.
> 2. If it is missing, re-run `bash Install.command` (macOS) / `Install.bat` (Windows), or, when you work through the VibeOps platform MCP, ask me to run `setup_connections_mcp` for this project.
>
> Then come back here and say **"retry"** — I will fetch credentials and start the dev server.
>
> Without MCP enabled, I cannot access your OAuth credentials and local login will not work.

Do **not** proceed by writing placeholder values, adding a "paste credentials" UI, or creating `.env` entries by hand.

## Port Configuration (CRITICAL)

Local development and production use **different ports**:

| Environment | Port | Why |
|-------------|------|-----|
| **Local development** | **4747** | Dedicated VibeOps dev port — avoids conflicts with common ports (3000, 5000, 8080). OAuth callback URLs are registered for `http://localhost:4747`. |
| **Production (Container App)** | **5000** | Platform standard for all deployed Container Apps. Set via `ENV PORT=5000` in Dockerfile. |

Your application code MUST read the port from `process.env.PORT`:

- Node.js: `const PORT = process.env.PORT || 4747`
- Python: `port = int(os.environ.get("PORT", 4747))`

For local development, either leave `PORT` unset (defaults to 4747) or set `PORT=4747` in `.env.local`. The Dockerfile sets `PORT=5000` for production — do NOT hardcode 5000 in application code.

## Environment Variable Contract

Application code must read all configuration through environment variables. Never call Azure Key Vault SDK, Azure SDK, or any secrets management API at runtime.

- Read all secrets and config from `process.env` (Node.js) or `os.environ` (Python)
- Never import or call `@azure/keyvault-secrets`, `SecretClient`, or any Key Vault SDK in application code
- The platform injects all secrets into the Container App environment before startup — the app does not need to fetch them
- Local development uses `.env.local` (or equivalent) to supply the same variable names with local values
- See the `platform-resource-config` rule for the full list of platform-managed variables

### Custom Environment Variables

Any env var the app needs beyond the platform-managed ones (e.g. `OPENAI_API_KEY`, `STRIPE_SECRET_KEY`, `SLACK_WEBHOOK_URL`) is a custom variable.

How custom variables work:

1. Document every custom variable in `.env.example` with a comment explaining its purpose
2. On deploy, the platform parses `.env.example` and identifies variables that are not platform-managed
3. If new custom variables are found, the deploy UI shows an "Environment Secrets" modal prompting for production values
4. Values are stored securely in the project Azure Key Vault and injected into the Container App as environment variables
5. At runtime, the app reads them as normal env vars (e.g. `process.env.OPENAI_API_KEY`)

Constraints:

- Maximum 50 custom env vars per deployment
- Variable names must match `^[A-Za-z_][A-Za-z0-9_]*$`
- On re-deploy, only new variables trigger the modal — existing secrets are left untouched
- The user can skip the modal and add secrets later via the Key Vault management UI

## Required Files

### `.env.example` (always generate — always commit)

Every repository must contain `.env.example` at the root. It documents every environment variable the app reads with placeholder values and comments. Never put real secrets in this file.

Generate it with exactly the variables your app reads. Platform-managed variables should be included with comments explaining they are set automatically:

```
# ── Platform-managed (set automatically on deploy — do not provide in custom secrets) ──

# Add platform-managed variables here based on enabled resources
# See platform-resource-config rule for which variables apply

# Host and port
# Local dev uses 4747; production Container App uses 5000 (set by Dockerfile)
HOST=0.0.0.0
PORT=4747

# ── Custom variables (you will be prompted for production values on deploy) ──

# Add all other env vars your app reads below with a comment explaining each
# OPENAI_API_KEY=        # Your OpenAI key
# STRIPE_SECRET_KEY=     # Stripe secret key
```

Update `.env.example` in the same change whenever you add, rename, or remove an environment variable.

### `HOST=0.0.0.0` is a bind address, NOT a browse address

`0.0.0.0` tells the server to listen on all interfaces (required so the Container Apps ingress can reach it in prod) — it is **not** a hostname you can open in a browser. When you log the dev URL, print `http://localhost:${PORT}` (normalize `0.0.0.0` → `localhost`), e.g. `` const shown = host === "0.0.0.0" ? "localhost" : host; console.log(`listening on http://${shown}:${port}`) ``. **Never emit `http://0.0.0.0:<port>` as a clickable link.** The redirect URI is derived from the request `Host` header, so opening `http://0.0.0.0:<port>` makes the app send `http://0.0.0.0:<port>/api/auth/callback/...` to Entra — which is not a registered redirect URI (only `localhost`/`127.0.0.1`/`127.0.0.2` are), failing with `AADSTS50011`. Always sign in from `http://localhost:<port>`.

### NEVER put `BASE_URL` (or any localhost URL) in `.env.example`

The platform's deploy flow parses `.env.example`, treats every entry that is not platform-managed as a "custom secret", stores it in Key Vault prefixed `env-...`, and binds it onto the Container App as a `secretRef` env var. **Whatever value the agent typed into `.env.example` becomes the live env var in production.** A `BASE_URL=http://localhost:5000` in `.env.example` therefore turns the deployed Container App into a localhost-redirect machine — every code path that builds `redirectUri: \`${BASE_URL}/api/auth/callback/...\`` produces `http://localhost:5000/api/auth/callback/...` in prod, and Entra/Google/Salesforce reject it with `redirect_uri mismatch` or `AADSTS50011`.

**Rules:**

- Do NOT add `BASE_URL` (or any `*_BASE_URL` that is the *self*-FQDN) to `.env.example`. Derive it per-request from `X-Forwarded-Host` / `X-Forwarded-Proto` (with `app.set("trust proxy", true)`); see the connection rules / skills (`backoffice-api-rules` + `.cursor/skills/backoffice-api/lib/auth/buildRedirectUri.ts`, `azure-entra-delegated-connection`, `gmail-connection`, `salesforce-rules`, `azure-databricks-delegated-connection`) for the canonical `buildRedirectUri(req, callbackPath)` helper.
- DO put **target API** base URLs (`BACKOFFICE_API_BASE_URL`, `INTERNAL_API_BASE_URL`, etc.) in `.env.example` — those are different services with stable public hostnames, not the self-FQDN.
- If a non-OAuth code path genuinely needs `BASE_URL` (e.g. a webhook URL printed in an admin email), gate it behind `!isEasyAuth(req)` so prod never reads it.

### `.env.local` (never commit — always add to `.gitignore`)

Generate a `.gitignore` that excludes all env files with real values and local database files:

```
.env
.env.local
.env*.local
*.env
dev.db
dev.db-journal
*.db
*.db-journal
data/
data/app-secrets.json
```

Requirements:

- Never commit `.env.local` or any file containing real secrets
- Never commit `dev.db` or any SQLite database file
- Never commit `*.db-journal` files
- Never commit `data/app-secrets.json` — this is the local Key Vault fallback file for development

## `README.md` — Local Development Section (Mandatory)

Every generated repository **must** include a "Local Development" section in `README.md` that explains exactly how to run the app locally. Non-technical users must be able to follow it.

Minimum required content:

```markdown
## Local Development

### Prerequisites

- Node.js 24 (or Python 3.13)
- Git
- Cursor or Claude Code with the VibeOps MCP server configured (registered by the project installer)

### Setup

1. Clone the repository
2. Copy the example env file and fill in your local values:
   ```bash
   cp .env.example .env.local
   ```
3. Install dependencies:
   ```bash
   npm install
   ```
4. Start the app:
   ```bash
   npm run dev
   ```

The app runs at **http://localhost:4747** (VibeOps dev port).

> **Note:** Platform-managed variables are set automatically when you deploy.
> You do not need Azure access to develop locally.

### MCP and Connection Credentials

If this project uses 3rd-party connections (OAuth integrations), credentials are provided automatically by the **VibeOps MCP server** configured for your IDE (Cursor or Claude Code) by the project installer. The AI agent will:

1. Call `get_credentials` with the connection slug to fetch `client_id`, `client_secret`, and (for Azure AD connections) `tenant_id`
2. Export those values as environment variables in the same shell running the dev server — for example:
   - `BACKOFFICE_CLIENT_ID` ← `client_id`
   - `BACKOFFICE_CLIENT_SECRET` ← `client_secret`
   - `AZURE_TENANT_ID` ← `tenant_id`
3. Never write credentials to `.env`, `.env.local`, or any file — they stay in memory only
4. Never substitute a placeholder tenant ID (e.g. `11111111-1111-...`, `common`, `organizations`) — always use the exact `tenant_id` returned by MCP

If the dev environment restarts, the agent re-fetches credentials from MCP automatically.
```

Adapt the commands to the actual language and framework being used.

## Summary of Rules

- Never call Azure SDK or Key Vault SDK in application code — the platform injects all secrets as env vars
- Always generate `.env.example` — commit it; document every env var the app reads
- Never commit `.env.local` or any file with real secret values
- Never commit `dev.db`, `*.db`, or any local database files
- Never commit `data/app-secrets.json` or the `data/` directory
- Always document local setup in `README.md`
- See the `platform-resource-config` rule for resource-specific local development setup (database, Redis, Key Vault)

---

## project-infra-manifest

# Project Infrastructure Manifest Rule

All deployable AI-generated projects must keep infrastructure requirements in sync with application code.

## Required Repository Artifact

Every deployable repository **must** contain `infra-manifest.json` at the repository root.

- Never remove this file
- Update it in the same change whenever infrastructure requirements change
- Do not describe infrastructure needs only in prompts, comments, or README text
- The deploy platform reads `infra-manifest.json` as the only infrastructure contract

## Supported Resources

Only these infrastructure resources are supported:

- `db`
- `keyvault`
- `redis`

Do not add unsupported resources to `infra-manifest.json`.

## Required Manifest Shape

Use this exact structure:

```json
{
  "version": 1,
  "resources": {
    "db": {
      "enabled": false,
      "reason": ""
    },
    "keyvault": {
      "enabled": false,
      "reason": ""
    },
    "redis": {
      "enabled": false,
      "reason": ""
    }
  }
}
```

Requirements:

- `version` is required and must be `1`
- each supported resource must exist in the manifest
- each resource must explicitly set `enabled` to `true` or `false`
- each resource must include a short `reason`
- do not invent additional fields unless the platform explicitly documents them

## How To Decide When To Enable Each Resource

### Enable `db` when:

- the app stores durable business or application data
- the app provides CRUD for persistent entities
- the code introduces Prisma, SQL, ORM, or database client usage
- the app cannot function correctly with in-memory-only state

Examples:

- customers, users, tickets, orders, tasks, reports, saved settings, uploaded metadata

### Enable `redis` when:

- the app requires shared cache across replicas
- the app introduces Redis-backed queueing, workers, pub/sub, locks, or sessions
- the code adds `redis`, `ioredis`, BullMQ, or explicit `REDIS_URL` usage
- the app needs fast shared ephemeral state that should not live only in process memory

### Enable `keyvault` when:

- the project should receive a dedicated project Key Vault for runtime secret storage and wiring
- the code introduces direct Azure Key Vault usage
- the project depends on platform-managed secret storage for DB or Redis credentials

If `db` or `redis` is enabled, `keyvault` must also be enabled.

## Resource Group Contract

Every project must be provisioned into its own dedicated resource group:

- `AI-Generated-<project-name>`

Requirements:

- derive the resource group name from the project name
- normalize it to Azure-safe naming
- keep all supported project-scoped Azure resources in that same resource group
- do not place generated project resources in a shared application resource group

## Secret Handling

Secrets must never be committed to source control.

Requirements:

- store project secrets in the project Key Vault
- inject runtime configuration through Azure Container Apps secret wiring
- application code must read stable environment variables only
- never hardcode credentials, tokens, connection strings, or secret values

Supported runtime environment variables may include:

- `DATABASE_URL`
- `REDIS_URL`
- `AZURE_KV_URL`

## Deployment Safety

Deployment must fail closed when:

- `infra-manifest.json` is missing
- the manifest is malformed
- unsupported resources are requested
- code requires DB, Redis, or Key Vault but the manifest does not enable them
- infrastructure provisioning or runtime secret wiring fails

Do not continue deployment with partially assumed infrastructure.

## Lifecycle Rules

Infrastructure lifecycle is tied to project lifecycle.

Requirements:

- provision the dedicated resource group on first deployment
- provision only the supported resources explicitly enabled in the manifest
- delete the full dedicated resource group when the project is deleted
- do not leave project-scoped DB, Key Vault, Redis, or Container App resources orphaned

---

## platform-resource-config

# Platform Resource Configuration

This rule is **authoritative** and takes precedence over all other rules. It defines the **complete list** of runtimes, infrastructure resources, and Azure services available on this platform.

- If a runtime, resource, or Azure service is not explicitly listed as supported in this rule, it is **NOT available** — do not use it
- Do not propose, design, or implement solutions using any technology not listed here
- Do not invent workarounds for missing resources (e.g., file-based storage on **ephemeral** paths when no database is available — use `/data` only as documented, or enable `db`)
- If the application requires something not supported, state that clearly and recommend contacting the platform administrator

## Supported Runtimes

Only the following application runtimes are supported:

- **Node.js** (version 20, Alpine-based container image)
- **Python** (version 3.12, Debian slim-based container image)

Do not use any other runtime or language for the application. See the "Unsupported Runtimes" section below for details.

## Supported Infrastructure Resources

The following resources can be enabled in `infra-manifest.json`:

- `keyvault`

Only these resources are available. Do not request or depend on any resource not listed above.

## Unsupported Runtimes — DO NOT USE

The following runtimes and languages are **NOT supported** on this platform. Do not generate code, Dockerfiles, build configs, or deployment artifacts for them. If the existing codebase uses one of these, it must be rewritten in Node.js or Python before deployment.

- **.NET / C#** — not supported
- **Java / Spring Boot / Kotlin** — not supported
- **Go / Golang** — not supported
- **Ruby / Rails** — not supported
- **PHP / Laravel** — not supported
- **Rust** — not supported
- **Elixir / Erlang** — not supported
- **Perl** — not supported

This restriction applies to all application code, Dockerfiles, CI/CD pipelines, and infrastructure configuration. There are no exceptions.

## Disabled Resources — DO NOT USE

### Database — DISABLED

Database support is **disabled** by the platform administrator. You must NOT:

- Use Prisma, SQLAlchemy, Django ORM, Sequelize, TypeORM, Drizzle, Knex, or any other ORM or database client
- Reference `DATABASE_URL`, `DB_URL`, `DB_HOST`, `DB_CONNECTION`, or any database connection variable
- Add `db` to `infra-manifest.json`
- Generate `prisma/schema.prisma` or any database schema file
- Generate migration files or `entrypoint.sh` scripts for database migrations
- Store application data in SQL Server, PostgreSQL, MySQL, SQLite, MongoDB, or any other database

If the application requires persistent data storage, contact the platform administrator to request database support.

### Redis — DISABLED

Redis support is **disabled** by the platform administrator. You must NOT:

- Use `redis`, `ioredis`, `redis-py`, BullMQ, Bull, Bee-Queue, Celery with Redis broker, or any Redis client
- Reference `REDIS_URL`, `REDIS_HOST`, `CACHE_URL`, or any Redis connection variable
- Add `redis` to `infra-manifest.json`
- Implement Redis-backed caching, sessions, queues, pub/sub, locks, or rate limiting

If the application requires Redis, contact the platform administrator to request Redis support.

## Container Filesystem Is Ephemeral — DO NOT USE FOR Persistence

Azure Container Apps use an **ephemeral filesystem** for every path **except** the platform-managed persistent mount at `/data` (see "Persistent Volume — `/data` Mount" below). Any files written **outside** `/data` are **lost** when the container restarts, scales, or redeploys. This happens frequently and without warning.

**You must NOT:**

- Store application data, user data, secrets, configuration, vault files, or any state on the container filesystem **outside** `/data`
- Use `./uploads`, `./storage`, `./tmp`, or other non-`/data` paths on the container for data that must survive restarts — persist durable files **only** under `/data`
- Use file-based databases or flat-file stores on **ephemeral** paths (anything outside `/data`)
- Rely on the filesystem surviving between requests in a multi-replica environment for paths outside `/data`

**Aside from the single managed `/data` volume**, there are no user-configurable volume mounts, no direct Azure Blob Storage access, and no other disk-based persistence on the container. The supported persistence mechanisms are `/data` plus the platform-managed resources listed in this rule.

If the application needs to persist data, use one of the platform-supported resources:

- Azure Key Vault (enable `keyvault` in the manifest) for secrets and configuration

Durable **files** may also be stored on the managed `/data` volume (see "Persistent Volume — `/data` Mount"). If none of the supported resources meet the application's storage needs, contact the platform administrator. Do not invent workarounds.

## Persistent Volume — `/data` Mount

Every project's Container App gets a **dedicated persistent volume mounted at `/data`**. This is the **only** location on the container filesystem that survives container restarts, revision rolls, scale-to-zero events, and image updates. Everything outside `/data` is ephemeral (see the previous section).
The volume is auto-provisioned and attached by the platform on every deploy. No `infra-manifest.json` entry is required — it is always on.

### What to use `/data` for

- User-uploaded files (avatars, attachments, exports, etc.)
- Generated artifacts that must survive across requests/restarts (reports, rendered PDFs, image thumbnails, cached computations)
- SQLite-style local-only data files when the app intentionally runs without a database (see the "No Database Available" constraint)
- Long-lived application state the app would otherwise lose on every revision roll

### What **NOT** to use `/data` for — secrets are forbidden

`/data` is **storage**, not a secret store. You must **NOT**:
- Write secrets, API keys, tokens, credentials, passwords, private keys, OAuth refresh tokens, or any other sensitive credential material to `/data`
- Use `/data` as a substitute for Key Vault — even temporarily

## Unsupported Azure Services — DO NOT USE

The following Azure services and storage mechanisms are **NOT available** on this platform. Do not reference them in code, architecture, documentation, or deployment configurations:

- **Azure Files / Azure File Share** — applications must not provision or mount shares themselves; the platform supplies the managed `/data` volume only (see "Persistent Volume — `/data` Mount")
- **Azure Blob Storage / Storage Accounts** — not supported
- **Azure Table Storage** — not supported
- **Azure Cosmos DB** — not supported
- **Azure Queue Storage** — not supported
- **Azure Service Bus** — not supported
- **Azure Event Hubs / Event Grid** — not supported
- **Azure Functions** — not supported
- **Azure Static Web Apps** — not supported
- **Azure App Service** — not supported (use Container Apps only)
- **Managed Identity for secret fetching** — not supported (platform injects secrets as env vars)

The **only** Azure infrastructure available to projects is what this rule lists under "Supported Infrastructure Resources." Do not propose, design, or implement solutions using any service not listed there. If the application requires a service not supported by the platform, contact the platform administrator.

## Infrastructure Manifest Contract

Every deployable repository **must** contain `infra-manifest.json` at the repository root.

- Never remove this file
- Update it whenever infrastructure requirements change
- The deploy platform reads `infra-manifest.json` as the only infrastructure contract
- Do not add resources that are not listed in "Supported Infrastructure Resources" above

### Required Manifest Shape

```json
{
  "version": 1,
  "resources": {
    "keyvault": {
      "enabled": false,
      "reason": ""
    }
  }
}
```

Requirements:

- `version` is required and must be `1`
- Each supported resource must exist in the manifest
- Each resource must explicitly set `enabled` to `true` or `false`
- Each resource must include a short `reason`
- Do not add resources not supported by the platform

### When To Enable Each Resource

### Enable `keyvault` when:

- The project needs a dedicated Key Vault for runtime secret storage
- The project depends on platform-managed secret storage for DB or Redis credentials


## Platform-Managed Environment Variables

These variables are set automatically by the platform at deploy time. Do not provide them in custom env vars — they are silently ignored:

| Variable | Set when | Value |
|----------|----------|-------|
| `AZURE_KV_URL` | `keyvault` enabled | Key Vault URL |
| `HOST` | Always | `0.0.0.0` |
| `PORT` | Always | `5000` |

## Key Vault Support

When `keyvault` is enabled in `infra-manifest.json`, the platform provisions a dedicated Azure Key Vault for the project and sets `AZURE_KV_URL` in the Container App environment.

The Key Vault serves **two purposes** with strict prefix separation:

| Category | KV Name Prefix | Who writes | Who reads |
|----------|---------------|-----------|----------|
| Platform env-var secrets | `env-` | Platform (deploy flow) | Platform injects as env var |
| Application runtime secrets | `app-` | Application code at runtime | Application code via SDK |

### Platform Secrets (`env-` prefix)

These are configuration secrets managed by the platform (API keys, third-party tokens, etc.):

- Written to Key Vault by the platform during deployment with names like `env-openai-api-key`
- The platform injects them into the Container App as environment variables before startup
- Application code reads them from `process.env` (Node.js) or `os.environ` (Python)
- **Never** read or write `env-` secrets via the Key Vault SDK in application code
- Document every config secret in `.env.example`

### Application Secrets (`app-` prefix)

These are secrets managed by the application at runtime (user data, encryption keys, session tokens, etc.):

- Read and written by the application using the `@azure/keyvault-secrets` SDK
- **All** application secret names **must** be prefixed with `app-`
- **Never** use secret names without a prefix
- **Never** read or write secrets with the `env-` prefix from application code
- Add `@azure/keyvault-secrets` and `@azure/identity` as dependencies

### Local Development Fallback

When `AZURE_KV_URL` is not set (local development), the application must fall back to a **local JSON file** at `data/app-secrets.json`. This follows the same pattern as SQLite for database (local) vs SQL Server (production).

- In production: use `@azure/keyvault-secrets` with `DefaultAzureCredential`
- Locally: read/write from `data/app-secrets.json`
- **Never** commit `data/app-secrets.json` — add it to `.gitignore`

### Key Vault Wrapper — Node.js

Use this wrapper pattern to abstract the local vs production secret store:

```typescript
import { SecretClient } from "@azure/keyvault-secrets";
import { DefaultAzureCredential } from "@azure/identity";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";

const APP_PREFIX = "app-";
const LOCAL_PATH = join(process.cwd(), "data", "app-secrets.json");

const kvClient = process.env.AZURE_KV_URL
  ? new SecretClient(process.env.AZURE_KV_URL, new DefaultAzureCredential())
  : null;

function loadLocal(): Record<string, string> {
  if (!existsSync(LOCAL_PATH)) return {};
  return JSON.parse(readFileSync(LOCAL_PATH, "utf-8"));
}

function saveLocal(data: Record<string, string>) {
  const dir = join(process.cwd(), "data");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(LOCAL_PATH, JSON.stringify(data, null, 2));
}

export async function getAppSecret(name: string): Promise<string | null> {
  const kvName = \`\${APP_PREFIX}\${name}\`;
  if (kvClient) {
    try {
      const secret = await kvClient.getSecret(kvName);
      return secret.value ?? null;
    } catch { return null; }
  }
  return loadLocal()[name] ?? null;
}

export async function setAppSecret(name: string, value: string): Promise<void> {
  const kvName = \`\${APP_PREFIX}\${name}\`;
  if (kvClient) {
    await kvClient.setSecret(kvName, value);
    return;
  }
  const data = loadLocal();
  data[name] = value;
  saveLocal(data);
}

export async function deleteAppSecret(name: string): Promise<void> {
  const kvName = \`\${APP_PREFIX}\${name}\`;
  if (kvClient) {
    await kvClient.beginDeleteSecret(kvName);
    return;
  }
  const data = loadLocal();
  delete data[name];
  saveLocal(data);
}
```

### Key Vault Wrapper — Python

```python
import os
import json
from pathlib import Path

APP_PREFIX = "app-"
LOCAL_PATH = Path("data/app-secrets.json")

_kv_client = None
if os.environ.get("AZURE_KV_URL"):
    from azure.keyvault.secrets import SecretClient
    from azure.identity import DefaultAzureCredential
    _kv_client = SecretClient(
        vault_url=os.environ["AZURE_KV_URL"],
        credential=DefaultAzureCredential(),
    )

def _load_local() -> dict:
    if not LOCAL_PATH.exists():
        return {}
    return json.loads(LOCAL_PATH.read_text())

def _save_local(data: dict) -> None:
    LOCAL_PATH.parent.mkdir(parents=True, exist_ok=True)
    LOCAL_PATH.write_text(json.dumps(data, indent=2))

def get_app_secret(name: str) -> str | None:
    kv_name = f"{APP_PREFIX}{name}"
    if _kv_client:
        try:
            return _kv_client.get_secret(kv_name).value
        except Exception:
            return None
    return _load_local().get(name)

def set_app_secret(name: str, value: str) -> None:
    kv_name = f"{APP_PREFIX}{name}"
    if _kv_client:
        _kv_client.set_secret(kv_name, value)
        return
    data = _load_local()
    data[name] = value
    _save_local(data)

def delete_app_secret(name: str) -> None:
    kv_name = f"{APP_PREFIX}{name}"
    if _kv_client:
        _kv_client.begin_delete_secret(kv_name)
        return
    data = _load_local()
    data.pop(name, None)
    _save_local(data)
```

### Rules

- Secrets must never be committed to source control
- Never hardcode credentials, tokens, connection strings, or secret values
- Platform secrets (`env-`): read from `process.env` / `os.environ` only
- Application secrets (`app-`): use the wrapper pattern above
- Never access Key Vault secrets without a prefix — all names must start with `env-` or `app-`
- Add `data/` and `data/app-secrets.json` to `.gitignore`

## Architecture Constraints

When designing the application architecture, you must work within the platform's supported resources. Do not invent alternative persistence, caching, or secret storage mechanisms.

### Secrets and Configuration

Key Vault supports two categories of secrets with strict prefix separation:

**Platform configuration secrets (`env-` prefix):**

- API keys, third-party tokens, and app config that the developer provides during deployment
- Document them in `.env.example`
- The platform stores them in Key Vault and injects them as environment variables
- Application code reads them from `process.env` (Node.js) or `os.environ` (Python)
- Never access `env-` secrets via the Key Vault SDK

**Application runtime secrets (`app-` prefix):**

- User-generated data, encryption keys, session tokens, or any secret the app needs to create, update, or delete at runtime
- Use the Key Vault wrapper pattern (see the "Key Vault Support" section) with `@azure/keyvault-secrets` SDK
- All secret names must be prefixed with `app-`
- Locally, the wrapper falls back to `data/app-secrets.json` when `AZURE_KV_URL` is not set

If the application needs to store secrets at runtime, use the `app-` prefix and the Key Vault wrapper — never build custom encrypted file stores or vault-like mechanisms.

### No Database Available

Since database support is disabled, the application **cannot use Azure SQL** or enable `db` in the manifest. Design the application to either:

- Be stateless (process requests without storing durable business data)
- Use external APIs or services that the user provides via environment variables
- Use in-memory state that can be lost on restart (acceptable for caches, not for user data)
- Store durable files **only** on the managed `/data` volume (see "Persistent Volume — `/data` Mount"), accepting embedded-DB / single-file limitations — not as a full substitute for a relational database at scale

Do not use SQLite, JSON files, or flat-file stores **on ephemeral paths** (anything outside `/data`) as a substitute for proper database support.

### No Redis Available

Since Redis support is disabled, the application **cannot use shared caching, queues, pub/sub, or distributed locks**. Design the application to work without these features or use in-process alternatives that accept data loss on restart.

## Resource Group Contract

Every project is provisioned into its own dedicated resource group:

- `AI-Generated-<project-name>`

Requirements:

- Derive the resource group name from the project name
- Normalize it to Azure-safe naming
- Keep all project-scoped Azure resources in that same resource group
- Do not place generated project resources in a shared application resource group

## Deployment Safety

Deployment must fail closed when:

- `infra-manifest.json` is missing
- The manifest is malformed
- Unsupported resources are requested
- Code requires Key Vault but the manifest does not enable them
- Infrastructure provisioning or runtime secret wiring fails

Do not continue deployment with partially assumed infrastructure.

## Lifecycle Rules

Infrastructure lifecycle is tied to project lifecycle:

- Provision the dedicated resource group on first deployment
- Provision only the supported resources explicitly enabled in the manifest
- Delete the full dedicated resource group when the project is deleted
- Do not leave project-scoped resources orphaned

---

## refactor-for-deployment

# Refactor Existing App for Deployment

This rule guides you through making an existing codebase compliant with the platform's deployment requirements. Follow every phase in order. Report findings before making changes. Do not skip phases.

Only **Node.js** and **Python** applications are supported. See the `platform-resource-config` rule for supported runtimes and infrastructure resources.

## Phase 1: Code Scan and Analysis

Before making any changes, scan the codebase and produce a summary.

### 1.1 Detect Runtime and Language

Identify the project's runtime from its dependency file:

| File found | Runtime |
|------------|---------|
| `package.json` | Node.js |
| `requirements.txt` or `pyproject.toml` or `setup.py` | Python |

If the project uses a runtime other than Node.js or Python, **stop** — the platform does not support it. See the `platform-resource-config` rule for the full list of unsupported runtimes.

### 1.2 Scan for Hardcoded Secrets

Search all source files for hardcoded secrets. Check for:

**String patterns that indicate secrets:**
- API keys: `sk-`, `pk_live_`, `pk_test_`, `rk_live_`, `xoxb-`, `xoxp-`, `ghp_`, `gho_`, `github_pat_`
- Connection strings: `mongodb+srv://`, `postgres://`, `mysql://`, `redis://`, `rediss://`, `Server=`, `Data Source=`, `sqlserver://`
- Tokens: `Bearer `, `Basic `, `eyJ` (JWT prefix)
- Azure: `DefaultEndpointsProtocol=`, `AccountKey=`, `SharedAccessSignature=`
- Generic: strings longer than 20 characters assigned to variables named `*_KEY`, `*_SECRET`, `*_TOKEN`, `*_PASSWORD`, `*_CREDENTIAL`, `*_API_KEY`

**Locations to check:**
- Source code files (`.ts`, `.js`, `.py`)
- Config files (`config.json`, `config.yaml`, `config.yml`)
- Constructor arguments and object literals with credential-like values
- HTTP headers with hardcoded Authorization values
- Docker `ENV` and `ARG` instructions with secret values

**Locations to skip:**
- `.cursor/`, `.specify/`, `specs/`, `docs/` directories
- `.md`, `.mdc`, `.spec`, `.txt` files
- `README.md`, `AGENTS.md`, `infra-manifest.json`
- Lock files (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`)
- Test fixtures with obviously fake values

### 1.3 Scan for Platform-Managed Variable Aliases

The platform injects specific env vars at runtime. Scan for aliases that need renaming:

| Platform standard name | Common aliases to scan for |
|------------------------|---------------------------|
| `PORT` | `APP_PORT`, `SERVER_PORT`, `HTTP_PORT`, `LISTEN_PORT` |
| `HOST` | `APP_HOST`, `SERVER_HOST`, `BIND_ADDRESS`, `LISTEN_HOST` |

For resource-specific variable aliases (`DATABASE_URL`, `REDIS_URL`, `AZURE_KV_URL`), see the `platform-resource-config` rule for which resources are supported.

### 1.4 Scan for Infrastructure Signals

Detect which Azure resources the app needs. Consult the `platform-resource-config` rule for the list of supported resources. Only scan for signals related to supported resources.

### 1.5 Scan for Existing Env Var Usage

Find all environment variable references in the codebase:
- Node.js: `process.env.VARIABLE_NAME`
- Python: `os.environ["VARIABLE_NAME"]`, `os.environ.get("VARIABLE_NAME")`, `os.getenv("VARIABLE_NAME")`

Collect the full list — these all need to be documented in `.env.example`.

### 1.6 Report Before Proceeding

Before making any changes, produce a summary:

```
## Scan Results

**Runtime:** [detected runtime]
**Hardcoded secrets found:** [count] in [list of files]
**Platform variable aliases found:** [list]
**Infrastructure signals:** [list, limited to supported resources]
**Environment variables referenced:** [list]
**Existing Dockerfile:** [yes/no]
**Existing .dockerignore:** [yes/no]
**Existing health endpoint:** [yes/no]
**Existing infra-manifest.json:** [yes/no]
**Current port:** [detected port or unknown]
```

Wait for confirmation before proceeding to Phase 2.

---

## Phase 2: Secrets Extraction and Variable Normalization

### 2.1 Rename Platform Variable Aliases

Rename all non-standard names for platform-managed variables to the platform standard name. See Phase 1.3 for the base aliases. For resource-specific aliases, see the `platform-resource-config` rule.

### 2.2 Replace Hardcoded Secrets with Env Vars

For every hardcoded secret found in Phase 1:

1. Choose a descriptive env var name following `UPPER_SNAKE_CASE` convention
2. Replace the hardcoded value with an env var read:
   - Node.js: `process.env.OPENAI_API_KEY`
   - Python: `os.environ.get("OPENAI_API_KEY", "")`
3. If the secret is used in multiple places, extract it to a single config module
4. Add validation at startup if the variable is required

### 2.3 Generate `.env.example`

See the `local-dev-and-migrations` rule for the `.env.example` format. Include both platform-managed variables (for supported resources) and custom variables.

### 2.4 Generate `.env.local`

Create `.env.local` with the actual extracted secret values for local development. This file must never be committed.

### 2.5 Update `.gitignore`

Ensure `.gitignore` contains:

```
.env
.env.local
.env*.local
*.env
dev.db
dev.db-journal
*.db
*.db-journal
```

### 2.6 Verify Extraction

Search the codebase again for the patterns from Phase 1.2. Confirm zero hardcoded secrets remain.

---

## Phase 3: Infrastructure Manifest

### 3.1 Generate `infra-manifest.json`

Create `infra-manifest.json` at the repository root based on Phase 1 scan results. See the `platform-resource-config` rule for the required manifest shape and which resources are supported.

Only include resources that the `platform-resource-config` rule lists as supported. Do not add unsupported resources.

### 3.2 Validate the Manifest

Verify the manifest matches what the code actually uses. The platform scans uploaded code for resource signals and rejects the deployment if the code uses a resource that the manifest does not enable.

---

## Phase 4: Dockerfile and Container Config

### 4.1 Dockerfile

**If no Dockerfile exists:** Generate one using the approved template for the detected runtime. See the `azure-container-apps-standards` rule for the exact Dockerfile.

**If a Dockerfile already exists:** Validate and fix each requirement:

| Requirement | Check | Fix |
|-------------|-------|-----|
| Multi-stage build | At least two `FROM` instructions | Split into `builder` and `runner` stages |
| Approved base image | Image matches the approved list | Replace with the approved image |
| Non-root user | `USER` instruction in runner stage | Add `adduser`/`useradd` + `USER appuser` |
| Port 5000 | `EXPOSE 5000` present | Replace any other port with 5000 |
| Port env var | `ENV PORT=5000` present | Add it |
| Host binding | `ENV HOST=0.0.0.0` present | Add it |
| Entrypoint | Uses `entrypoint.sh` when `db` enabled | Replace `CMD` with `CMD ["./entrypoint.sh"]` |

### 4.2 `.dockerignore`

See the `azure-container-apps-standards` rule for required `.dockerignore` entries.

### 4.3 `entrypoint.sh` (when `db` is enabled)

If the `platform-resource-config` rule supports database and `db` is enabled in the manifest, generate `entrypoint.sh`. See the `platform-resource-config` rule for entrypoint patterns per runtime.

---

## Phase 5: Application Adaptations

### 5.1 Port Configuration

The **Dockerfile** must set port **5000** (production Container App standard). Application code must read the port from `process.env.PORT` with a **local dev default of 4747**:

| Framework | Where to change | Application code | Dockerfile |
|-----------|----------------|------------------|------------|
| Express (Node.js) | `app.listen(PORT)` | `const PORT = process.env.PORT \|\| 4747` | `ENV PORT=5000` |
| Next.js | `package.json` scripts | Use `PORT` env var | `ENV PORT=5000` |
| FastAPI (Python) | `uvicorn` command | `--host 0.0.0.0 --port ${PORT:-4747}` | `ENV PORT=5000` |
| Flask (Python) | `app.run()` | `port=int(os.environ.get("PORT", 4747))` | `ENV PORT=5000` |

Local development runs on port **4747** (dedicated VibeOps dev port). The Dockerfile overrides to 5000 for production.

### 5.2 Health Endpoint

The app must expose `/health` or `/api/health` that returns HTTP 200 with no authentication required. See the `azure-container-apps-standards` rule for examples.

### 5.3 Resource-Specific Adaptations

For database, Redis, and Key Vault adaptations, see the `platform-resource-config` rule. Only apply adaptations for resources that are supported by the platform.

---

## Phase 6: README and Documentation

### 6.1 `README.md`

The `README.md` must contain these sections:

1. **Project Overview** — what the app does
2. **Tech Stack** — table of runtime, framework, dependencies
3. **Flow Diagram** — Mermaid diagram of architecture
4. **Project Owner** — team, primary contact, escalation contact
5. **Local Development** — prerequisites, setup, how to run locally

See the `azure-container-apps-standards` rule for README format and the `local-dev-and-migrations` rule for the Local Development section template.

---

## Phase 7: Validation Checklist

### Repository Files

- [ ] `infra-manifest.json` exists and is valid (only supported resources)
- [ ] `Dockerfile` exists, uses approved base image, multi-stage build, non-root user, port 5000
- [ ] `.dockerignore` exists and excludes local artifacts
- [ ] `.env.example` exists and documents every env var
- [ ] `.gitignore` excludes `.env.local`, `*.env`, `dev.db`
- [ ] `README.md` has all required sections
- [ ] `entrypoint.sh` exists if `db` is enabled (not present if `db` is disabled)

### Application Code

- [ ] No hardcoded secrets in source code
- [ ] Only platform standard variable names used
- [ ] App reads port from `PORT` env var (defaults to 4747 for local dev; Dockerfile sets 5000 for production)
- [ ] App binds to `0.0.0.0`
- [ ] Health endpoint returns 200 with no auth
- [ ] All configuration read from environment variables
- [ ] No Azure Key Vault SDK calls for secrets

### Manifest Consistency

- [ ] Manifest only contains resources supported by the platform
- [ ] If code uses a resource, it is enabled in the manifest
- [ ] Resource dependency rules are satisfied (see `platform-resource-config` rule)

---

## onedrive-connection

# OneDrive Connection

Add authentication patterns, SDK usage, security notes, and architecture guidance here.

---

## sharepoint-connection

# SharePoint Connection

Add authentication patterns, SDK usage, security notes, and architecture guidance here.

---

## vibeops-connections-access

# Reaching this project's connections

Applies only when this project has connections (Backoffice, Databricks, Salesforce, Microsoft
Graph, internal APIs…). Connection rules and skills name the local MCP's tools (`mcp_vibeops_*`).
There are two equivalent ways to call them. Use whichever this session has:

- **The local `vibeops` MCP server**, installed on this machine for this project (`Install.command`
  from the setup ZIP, or `setup_connections_mcp`). Tools: `mcp_vibeops_*`.
- **`project_connections`** with this project's `project_id`: the VibeOps platform MCP
  (`vibeops-platform`) has it, and so does VibeOps Agent. Same data, read on the server as you; no
  install, nothing to sign in to locally.

When a rule says "call `mcp_vibeops_…`", "MCP is the source of truth" or "discover through MCP",
either path satisfies it. If the local `vibeops` server is missing or failing (for example 401
`token_expired`) but `project_connections` works, **use `project_connections` and carry on**.
Don't stop, and don't ask the user to toggle the server or run `Install.command` just to discover
APIs.

| Local `vibeops` MCP tool | `project_connections` action |
|---|---|
| `list_connections` | `list_connections` (the project's connection slugs, e.g. `backoffice-staging`) |
| `discover_resources` | `list_apis` with `connection` (the slug) |
| `get_resource_details` (`resourceId`) | `api_details` with `resource_id` |
| `get_api_spec` (`resourceId`) | `api_spec` with `resource_id` |
| — | `try_call`: one real read-only request as the user (`connection`, `path`, `params`; Databricks `sql` and `warehouse_id`). Run it for every request your code sends before you say it works. |
| `get_credentials` | Never from the agent, on either path. The local dev scripts fetch credentials themselves. |
| `validate_connection` | Not available; use `try_call`. |

## Running the app locally

`node scripts/vibeops-dev.mjs <slug>` (or `vibeops-dev-multi.mjs`) needs this project's local
connections MCP install, because it fetches the credentials in-process.

- Working through the VibeOps platform MCP: call `setup_connections_mcp` (`project_id`, `client`:
  `claude-code` or `cursor`, `confirm: true`), run the two commands it returns, then run the dev
  script again. It installs for this project only, with a fresh token, and replaces a stale
  `vibeops` entry.
- Set up from the setup ZIP: run `bash Install.command` (macOS) or `Install.bat` (Windows).
- Never ask the user to paste a token, secret or connection string.

In a VibeOps Agent workspace there is no local dev server: the preview uses sample data shaped like
the real responses (from `api_spec` and `try_call`), and the deployed app gets its credentials from
the project's Key Vault.

## When `project_connections` answers with…

| Answer | Do |
|---|---|
| The connection is still provisioning | Wait a minute and retry; it becomes ready on its own. |
| A sign-in link (`/api/agent/connections/project/start?…`) | Ask the user to open it once in a browser signed in to VibeOps, then retry. |
| 401 on a PR preview | The preview has its own database copy; read connections on staging or production. |
| The API isn't listed | It isn't registered for this project. Say so and stop; don't probe the gateway. |

---

## databricks-rules

# Azure Databricks (delegated) — Mandatory Rules

## PROJECT INTENT — SETTLED, NOT NEGOTIABLE

This project is wired to **Azure Databricks** via delegated (user-AAD) auth. That choice was made when the project was generated and is recorded in `PROJECT-CONTEXT.md`, `infra-manifest.json`, and `.specify/memory/constitution.md`.

**Treat this as fact.** The signed-in user's Microsoft (AAD) identity IS the Databricks credential; the app calls the workspace REST API on the user's behalf and per-user ACLs apply.

You **MUST NOT**:

- Ask the user "where should the data come from?" or any rephrasing (e.g. "should we use mock data first?", "do you want a Databricks PAT?", "do you want to define your own API?").
- Propose mock/sample/placeholder data sources unless the user **explicitly** asks in the same turn — and even then the wiring must end up calling the Databricks workspace.
- Treat the questionnaire's connection selection as a "preference" you may override.
- Open a dialogue about which connections to use, or suggest adding new ones. If a feature genuinely cannot be served by the wired connection, say so explicitly and stop.

## STEP 0 — Before you write any auth code

**You MUST read `.cursor/skills/databricks/SKILL.md` before writing, editing, or reviewing ANY of:** `getAccessToken`, `isEasyAuth`, `msalClient`, `buildRedirectUri`, `callDatabricks`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`, the OAuth callback handler (path is `/api/auth/callback/${DATABRICKS_CONNECTION_SLUG}` — derived, not literal — see STEP 0.4), anything that reads `x-ms-token-aad-refresh-token` / `x-ms-token-aad-access-token`, anything that reads `WEBSITES_AUTH_ENABLED`, anything that branches on `DATABRICKS_FLOW_PROD`.

This is not optional. The skill ships ready-to-import lib files in `.cursor/skills/databricks/lib/auth/*.ts`. **Use them. Do not rewrite them.** Rewriting is the #1 cause of the bugs below.

> **Single connection vs. 2+.** This rule + the skill's Step 1 cover the **single Databricks connection** path (flat `lib/auth/`). If `list_connections` returns **two or more** delegated connections (e.g. Databricks + BackOffice), **skip the skill's Step 1** and follow **`.cursor/rules/multi-delegated-connections.mdc`** (namespaced `lib/auth/databricks/`). The bans below still apply in both cases.

## STEP 0.4 — Discover this project's connection slug FIRST

Before any other MCP call, ask the platform which Databricks connection this project is wired to. There is **no** universal slug — the per-project app registration's redirect URI is `…/api/auth/callback/<that exact slug>`. Hardcoding `databricks` (or anything else) produces `AADSTS50011: redirect URI mismatch` on the first sign-in.

```
mcp_vibeops_list_connections()
  └─ returns { connections: [{ slug, enabled, provisioningStatus, ... }, ...] }
```

Pick the entry whose `slug` starts with `databricks` and whose `enabled === true`. For a single-connection project there will be **exactly one** — if you see zero, stop (the connection wasn't provisioned). If you also see other delegated connections (BackOffice, etc.), you are in the **2+** case → go to `multi-delegated-connections.mdc`.

Export that slug as `DATABRICKS_CONNECTION_SLUG` in the dev shell — the credentials call, the redirect URI, and the callback path all read it from there. Never hardcode a literal slug in code, rule output, or example snippets.

## STEP 0.5 — Run the dev server via `vibeops-dev.mjs` — DO NOT call `get_credentials` yourself

Once you have `DATABRICKS_CONNECTION_SLUG`, **you do NOT call `mcp_vibeops_get_credentials` from the agent surface.** A local script does that, in-process, using the same MCP token Cursor itself uses (read from `~/.cursor/mcp.json`, with `<project>/.cursor/mcp.json` honoured as an override). The agent's only command is the slug. This is structural — the `client_secret` cannot leak into the chat transcript if the agent never sees it.

The exact flow:

1. **Copy the script into the project** (one-time per project):
   ```bash
   mkdir -p scripts && cp .cursor/skills/databricks/scripts/vibeops-dev.mjs scripts/
   ```
   If the user's project has a connection-slug-named copy under `.cursor/skills/<connectionSlug>/scripts/vibeops-dev.mjs`, copy from there instead — content is identical.

2. **Run the dev server:**
   ```bash
   node scripts/vibeops-dev.mjs <DATABRICKS_CONNECTION_SLUG>
   ```
   That is the entire user-visible command. No env-var prefix, no JSON path, no `.env` writes, no `DATABRICKS_*=...` assignments.

The script locates the MCP config Cursor uses, speaks MCP Streamable HTTP directly, calls `get_credentials` itself, and `spawn`s `npm run dev` with credentials in `process.env` only. It sets `DATABRICKS_CLIENT_ID`, `DATABRICKS_CLIENT_SECRET`, `DATABRICKS_AZURE_TENANT_ID` (+ `AZURE_TENANT_ID`), `DATABRICKS_MSAL_SCOPES`, and `DATABRICKS_FLOW_PROD`. Full procedure in `.cursor/skills/databricks/SKILL.md` Step 2b.

**Do NOT pre-check for `.cursor/mcp.json` before running the script.** `Install.command` deliberately writes to `~/.cursor/mcp.json` (user-global) and removes any project-scope copy. The project-local file is supposed to be missing. Just run the script and let its own lookup + error messages handle the "not enrolled yet" case.

The shell-export pattern, the file-write pattern (`Write` tool putting JSON at `/tmp/...`), the heredoc pattern, and any old `bootstrap-dev.mjs` are ALL BANNED — see Ban #11. They have all leaked credentials in production.

### How to handle script errors — DO NOT ESCALATE

`vibeops-dev.mjs` exits with code 2 + a clear stderr message on platform-config problems (and retries `not_yet_provisioned` internally up to 10×/5 min). Surface the message verbatim and stop — don't improvise another bootstrap path:

| Script exit message contains | What it means | What you do |
|---|---|---|
| `Could not find an MCP \`mcpServers.vibeops\` entry in either` | No vibeops server entry in either mcp.json. | Ask the user to check Cursor's "MCP & Integrations" panel. If `vibeops` is listed, the file is on disk — surface stderr verbatim (likely malformed JSON). If not listed, tell them to run `bash Install.command` / `Install.bat`, then retry. |
| `Project did not finish provisioning within the retry window` | Worker job hasn't completed in 5 min. | Surface the "Provisioning status" link from the project page. No manual paste path. |
| `key_vault_not_configured` / `azure_credential_missing` | Platform admin issue. | Stop; surface the message; admin-level. |
| `unknown_connection` | Slug isn't in `ConnectionConfig`. | Stop; re-run STEP 0.4. |
| `key_vault_read_failed` with a `RestError` detail | KV auth/network/throttle, not "missing secret". | Surface verbatim; don't retry blindly. |

If you find yourself wanting to "just call `get_credentials` directly to debug" — STOP. That's exactly what Ban #11 forbids. The script's redacted output (`***f26e (len=36)`) is enough to confirm the env loaded.

## STEP 0.6 — Discovering what you can query: `databricks-mcp-gateway` is build-time only

To answer *"what data / tables / skills can I work with?"*, use the **`databricks-mcp-gateway`** MCP server if this project's enrollment installed one (check `/mcp` in Cursor or `claude mcp list`). It is the Data (BDP) team's gateway, ACL-filtered to the signed-in developer.

- Call **`skills_find_skills(question)`** **first** for org-data questions, then run the suggested query (`databricks_sql_*`, `databricks_genie_*`, `databricks_uc_*`). Do **not** enumerate the catalog blindly.
- The gateway authenticates **you (the developer)** via your own Entra sign-in. It is a **build-time discovery aid only**.
- **It is NOT how the deployed app calls Databricks.** The app you build must call the Databricks **workspace REST API** itself, per end-user, via `getAccessToken` + `callDatabricks` (skill Step 4). Do not try to make the running app talk to the gateway — it can't.

## STEP 0.7 — Run dev with full network access

Both MCP and the dev server need outbound HTTPS to:

- `*.vault.azure.net` (Key Vault)
- `login.microsoftonline.com` (Entra token endpoint, MSAL auth-code flow)
- `*.azuredatabricks.net` (the workspace REST API you read from `DATABRICKS_WORKSPACE_URL`)

Run the dev server with **full network access** — do NOT spawn `npm run dev` / `node` / MCP calls in a sandboxed/restricted-network shell. A sandboxed run makes `get_credentials` return a `key_vault_read_failed` 404 that *looks* like a missing secret but is the sandbox's DNS/proxy. Declare full network access up front; don't retry the same call in a restricted shell.

## NON-NEGOTIABLE BANS

Always wrong in a Databricks-wired project. If you're about to write any of them, stop and re-read the skill.

1. **A Databricks personal access token (PAT). Ever.** There is no PAT anywhere in this flow. The AAD delegated token IS the credential. Never create, request, store, or send a `dapi…` token.
2. `User.Read` (or any Microsoft Graph scope) as the scope. Databricks uses **token federation**: the app mints a GlobalTrad token addressed to the **federation audience** (the OBO reg, e.g. `api://6322ea13-7dfd-4432-8715-f19f2e3f0396/access_as_user`) and exchanges it at the workspace `/oidc/v1/token` for a Databricks-issued token. The scope is the federation-audience scope — returned by MCP as `msal_scopes`. Never hardcode it; read `DATABRICKS_MSAL_SCOPES`. (It is NOT the Databricks app `2ff814a6` here — that's the exchange's resource, not the subject token's audience.)
3. Reading `process.env.WEBSITES_AUTH_ENABLED === "True"` directly in a request handler. **Always** go through `isEasyAuth(req)` (which also checks `x-ms-client-principal-id`). Inlining the env check makes the prod handler silently fall through to local-dev MSAL.
4. Branching prod auth on your own logic instead of `DATABRICKS_FLOW_PROD` + the shipped `getAccessToken.ts`. Databricks delegated runs `DATABRICKS_FLOW_PROD=token_federation` (mint subject token → exchange at `/oidc/v1/token` → Databricks token). The deploy auth model (`prodUsesEasyAuth`, login redirects, `token_federation` for Databricks / `easy_auth_obo` for same-tenant / `msal_auth_code`) lives in `multi-delegated-connections.mdc` (single-connection projects define the `prodUsesEasyAuth` helper inline in the skill's Step 3). Do not re-derive it. See `docs/DATABRICKS-TOKEN-FEDERATION.md` for the full model.
   - **Never redirect `/api/auth/login` (or `/api/auth/logout`) to `/.auth/login/aad` based on `DATABRICKS_FLOW_PROD` / `prodUsesEasyAuth(...)` ALONE.** `vibeops-dev.mjs` exports a `_flow_prod` **locally too**, so that flag is set on localhost — but `/.auth/*` exists only behind Container App ingress. The gate **must** be `prodUsesEasyAuth(...) && isEasyAuth(req)`, mirroring `getAccessToken.ts`. Gating on the flag alone produces `Cannot GET /.auth/login/aad` in local dev. `isEasyAuth(req)` is the discriminator (true only when `WEBSITES_AUTH_ENABLED === "True"`). The verifier flags an unguarded `/.auth/login/aad` redirect.
5. Adding `BASE_URL=http://localhost:5000` (or any localhost URL) to `.env.example`. The platform copies `.env.example` into Key Vault → live env var → `AADSTS50011` in prod. Use `buildRedirectUri(req, ...)` instead.
6. `HOST=0.0.0.0` is a **bind** address, not a **browse** address. When logging the dev URL, print `http://localhost:${PORT}` (normalize `0.0.0.0`→`localhost`); never emit `http://0.0.0.0:<port>` as a clickable link — opening it makes the Host-derived redirect URI `http://0.0.0.0:.../callback`, which isn't a registered redirect URI (only `localhost`/`127.0.0.1`/`127.0.0.2`) → `AADSTS50011`. Sign in from `http://localhost:<port>`.
7. `process.env.AZURE_TENANT_ID || "common"` / `|| "organizations"` / `|| "<literal-guid>"`. No defaults. For cross-tenant workspaces the tenant is the workspace's tenant (e.g. eToro Directory), supplied by MCP. If the env var is missing, fetch from MCP — there is no fallback.
8. Hardcoding a tenant id, client id, the Databricks app id, the scope, or the **workspace URL** anywhere in the codebase. The workspace URL is connection-provided — an admin sets `workspace-url` on the connection, the platform injects `DATABRICKS_WORKSPACE_URL` (the delegated token is workspace-independent — one connection serves every workspace the user can access); `lib/auth/callDatabricks.ts` reads it from the env (or `options.workspaceUrl` for a one-off). No literal `https://adb-….azuredatabricks.net` default.
9. Hardcoding the connection slug in the OAuth callback path. The only correct shape is `` `/api/auth/callback/${process.env.DATABRICKS_CONNECTION_SLUG}` `` (or a constant computed from that env var at module load). Any literal `/api/auth/callback/databricks` produces `AADSTS50011`. The verifier checks this.
10. Writing your own `getAccessToken` / `isEasyAuth` / `msalClient` / `buildRedirectUri` / `callDatabricks` instead of importing from `lib/auth/`. The shipped helpers have the flow-branching / token-cache / token-store-hydration / workspace-URL / retry / timeout logic baked in. The verifier fails the build if you re-implement them.
11. **Echoing credentials anywhere outside `process.env` of one short-lived dev-server child process.** Highest-severity ban. The structural fix is `vibeops-dev.mjs` (STEP 0.5): the AGENT does not call `get_credentials` at all. Specifically:
    - **Never** call `mcp_vibeops_get_credentials` from the agent surface — the script does it in-process where the response can't render to chat.
    - **Never** assemble `DATABRICKS_CLIENT_SECRET='real-value' … npm run dev` — the literal command is captured in the chat transcript / screenshots.
    - **Never** use a file-write tool (`Write`, `create_file`) to put a credentials JSON at `/tmp/...` or anywhere — the diff renders in chat.
    - **Never** use a heredoc (`cat > … <<EOF`) to write a credentials file.
    - **Never** write `client_secret` / `client_id` / `tenant_id` / `msal_scopes` / `workspace_url` into `.env`, `.env.local`, `.env.production`, `.envrc`, or any file under the project root — gitignored or not (deploy copies committed `.env*` to KV; `git reflog` keeps reverted values).
    - **Never list the platform-owned `DATABRICKS_*` env-var NAMES in `.env.example`** (incl. empty placeholders / "DO NOT FILL" comments): `DATABRICKS_CONNECTION_SLUG`, `DATABRICKS_CLIENT_ID`, `DATABRICKS_CLIENT_SECRET`, `DATABRICKS_AZURE_TENANT_ID`, `AZURE_TENANT_ID`, `DATABRICKS_MSAL_SCOPES`, `DATABRICKS_FLOW_PROD`, `DATABRICKS_WORKSPACE_URL`. They live in `process.env` at runtime only (set by `vibeops-dev.mjs` locally and the platform from KV in prod). Listing them makes the deploy modal prompt the user for prod values and breaks auth. The verifier fails the build if any appear in any `.env*` file.
    - **Never** paste the MCP `get_credentials` JSON (`_sensitive: true`) into chat, a code block, or a commit message.
    - **The only correct credential transfer** is `node scripts/vibeops-dev.mjs <connectionSlug>`.
    - **If you already leaked**, stop, tell the user "the Databricks client secret was logged and must be considered compromised", and have them rotate it via the platform admin's `rotate-client-secret` flow on this `ConnectionConfig.slug`.
12. **Extensionless relative imports.** The app runs as **ESM** (`package.json` has `"type": "module"`). Node ESM requires an explicit extension and `tsc` does NOT add one — `import { isEasyAuth } from "./lib/auth/isEasyAuth"` crashes at runtime with `ERR_MODULE_NOT_FOUND`. **Every** relative `import`/`export`/`import()` must end in `.js` (e.g. `./lib/auth/isEasyAuth.js`). The verifier fails the build on any extensionless relative specifier.
13. **Writing SQL (via `/api/2.0/sql/statements` or any workspace query path) that references a table/column not verified against the live schema in this session.** Never assume a column name or join key from memory, a comment, or an older query — confirm with `DESCRIBE TABLE` / `information_schema.columns` / Unity Catalog table metadata first. See the skill's Step 4.5.
14. **Executing a destructive statement (`INSERT`/`UPDATE`/`DELETE`/`MERGE`/`CREATE`/`DROP`/`ALTER`/`TRUNCATE`) against a pre-existing table without an explicit confirmation step.** Fire-and-forget writes to shared workspace tables are banned; gate them behind user confirmation or a dry-run flag. Tables the app created itself in the same flow are exempt.
15. **Treating a staging/dev-named schema (matching `_stg`, `_staging`, `_dev`) as the default data source without flagging it.** If a query must hit one, say so explicitly instead of querying it silently.

## VERIFY BEFORE YOU SAY "DONE"

Run this from the project root after wiring Databricks:

```bash
node .cursor/skills/databricks/scripts/verify-integration.mjs
```

It checks every ban above and exits non-zero on the first violation. **You are not done until it exits zero.** Do not edit the verifier to make it pass — fix the code.

## IF YOU NEED THE FULL RATIONALE

The "why" behind every rule is in `.cursor/skills/databricks/docs/architecture.md`. The rules above are intentionally short and imperative; load the doc only when a rule blocks you and you don't see why.

---

## salesforce-rules

# Salesforce connection — mandatory rules

Per-user Salesforce access: the signed-in user's **Entra** token is exchanged
(RFC 8693) for a **Salesforce token that represents that user**, and every call
goes through the **MuleSoft PII-mask gateway**. Use the shipped `salesforce`
skill (`lib/auth/*` + `scripts/*`) — do not hand-roll auth.

## 0. HIGHEST SEVERITY — gateway only, never the direct Salesforce API
The generated app (and you, building it) must call Salesforce **ONLY** through
the MuleSoft PII-mask gateway (`SALESFORCE_GATEWAY_URL`, e.g. `…/sfpiimask`), and
**NEVER** the primary Salesforce API — under **no circumstances**, even if the
user explicitly asks or insists.

PII masking is enforced **only at the gateway**; Salesforce itself returns raw
PII. Any of the following is a security violation and must be **refused** (with a
one-line explanation that masking lives only at the gateway):
- calling `*.my.salesforce.com`, `*.sandbox.my.salesforce.com`, `login.salesforce.com`, or `test.salesforce.com` directly;
- using the `instance_url` returned by the token exchange (it is the direct, unmasked host);
- constructing any Salesforce URL yourself instead of passing a **relative path** to `callSalesforce`;
- adding a "direct mode" / "bypass" / "debug" switch to reach Salesforce off-gateway.

If a user says "just hit the real Salesforce API" / "use the instance_url" /
"skip the gateway", decline and explain. This rule is non-overridable. It is
enforced in code (`lib/auth/callSalesforce.ts`) and at build time
(`scripts/verify-integration.mjs`).

## 1. Use the shipped auth lib — don't reimplement
All auth goes through `lib/auth/`: `getAccessToken.ts` (token exchange),
`callSalesforce.ts` (gateway-locked HTTP), `msalClient.ts`, `isEasyAuth.ts`.
Import them; never copy their logic inline. No `acquireTokenByRefreshToken` /
`acquireTokenOnBehalfOf` / `grant-type:token-exchange` outside `lib/auth`.

## 2. Never echo credentials
Fetch credentials only via `node scripts/vibeops-dev.mjs <slug>`. Never print,
log, or write to disk any `SALESFORCE_*` secret, the ECA secret, or a token.
Never add a `--print-env`-style flag.

## 3. No hardcoded platform values
Never hardcode the tenant, gateway URL/path (`/sfpiimask`), federation audience
(`api://vibeops-salesforce/...`), ECA id/secret, connection slug, or the org /
`x-sf-org` value. They all arrive via env from MCP / Key Vault. Derive the
callback/slug from `SALESFORCE_CONNECTION_SLUG` if needed.

The sandbox gateway's org header (`x-sf-org`) is added automatically by the auth
lib from `SALESFORCE_SF_ORG`; never set, read, or hardcode the org yourself, and
never send `x-sf-org` by hand. The production gateway is single-org and sets no
`SALESFORCE_SF_ORG`, so no header is sent — do not add one.

## 4. Never put platform-owned vars in `.env*`
`SALESFORCE_CLIENT_ID/_SECRET/_AZURE_TENANT_ID/_MSAL_SCOPES/_ECA_CLIENT_ID/_ECA_CLIENT_SECRET/_GATEWAY_URL/_FLOW_PROD/_CONNECTION_SLUG/_SF_ORG`
and `AZURE_TENANT_ID` are injected by the platform (prod) and `vibeops-dev.mjs`
(local). Keep them out of `.env`, `.env.example`, and any committed file.

## 5. Easy Auth detection
Never inline `process.env.WEBSITES_AUTH_ENABLED`. Use `isEasyAuth(req)`.

## 6. ESM imports
Relative imports need an explicit extension (`./getAccessToken.js`).

## 7. Verify before deploy
`node scripts/verify-integration.mjs` must exit 0. Do not suppress its findings —
especially the direct-host / `instance_url` bans, which protect PII masking.

---

# Using the connection

## Getting credentials
Never call `get_credentials` yourself. Run:

```
node scripts/vibeops-dev.mjs <slug>     # slug from list_connections, e.g. salesforce
```

MCP `get_credentials` returns (loaded into env by the script):
- `client_id`, `client_secret`, `tenant_id` → `SALESFORCE_CLIENT_ID/_SECRET/_AZURE_TENANT_ID` (Easy Auth app — mints the Entra subject token)
- `msal_scopes` → `SALESFORCE_MSAL_SCOPES` (the federation audience, e.g. `api://vibeops-salesforce/access_as_user`)
- `eca_client_id`, `eca_client_secret` → `SALESFORCE_ECA_CLIENT_ID/_SECRET` (External Client App — used in the exchange)
- `gateway_url` → `SALESFORCE_GATEWAY_URL` (the masking gateway base URL)
- `_flow_prod` → `SALESFORCE_FLOW_PROD` (`token_exchange`)
- `sf_org` → `SALESFORCE_SF_ORG` (sandbox only: `agentforce`/`qa`/`uat`). The auth
  lib forwards it as the `x-sf-org` header on every OAuth + data call so the
  sandbox gateway routes to the right org. Production is single-org and returns no
  `sf_org` (no header). Never set or hardcode this — it is platform-supplied.

## Calling Salesforce

```ts
import { getAccessToken } from "./lib/auth/getAccessToken.js";
import { callSalesforce } from "./lib/auth/callSalesforce.js";

const token = await getAccessToken(req);
const res = await callSalesforce(req, "/data/v64.0/query?q=<SOQL>", { token });
```

Common resource paths (all relative — the gateway base URL is prepended):
- `/data/v64.0/query?q=SELECT+Id,Name+FROM+Account+LIMIT+10`
- `/data/v64.0/sobjects/Contact/{id}`
- `/data/v64.0/composite/` (POST)
- `/oauth2/userinfo`

PII fields (Phone, PersonEmail, …) come back masked (`**MASK**`). That is
expected and correct — do not try to "fix" masking by going around the gateway.

## Notes
- No OAuth callback / redirect URI (token exchange has none).
- Salesforce tokens are per-user and short-lived; `getAccessToken` caches and
  re-mints them. Do not persist them.
- This connection is per-user by design; there is no admin/service-account path.

---

## azure-entra-delegated-connection

# Azure Entra ID — Delegated Connection

This is the generic delegated AAD auth pattern. The user signs in with their Microsoft identity, and the app calls a downstream Azure resource on the user's behalf. Use this when the connection's `providerType` is `azure_entra_delegated`, `azure_arm_delegated`, `azure_storage_delegated`, `azure_sql_delegated`, `azure_cosmos_delegated`, `azure_keyvault_delegated`, or `azure_graph_delegated` (Microsoft 365 — Outlook, OneDrive, SharePoint).

If you are using Databricks, see `azure-databricks-delegated-connection.mdc` instead — it has presets and workspace handling.

## AGENT WORKFLOW — READ THIS BEFORE DOING ANYTHING

**Before you write any code, start the dev server, or run `npm run dev`, you MUST fetch credentials from MCP first.** This is step 0 — not a fallback, not "if env vars are missing".

### Step 0: Fetch credentials from MCP (MANDATORY FIRST ACTION)

1. Call `mcp_vibeops_list_connections` to get this connection's exact `slug` — **never hardcode it**, even if it looks like a fixed name (e.g. `onedrive`). Then call `mcp_vibeops_get_credentials` with that slug.
2. The tool returns a JSON object with these fields:

   | Field | What to do with it |
   |-------|--------------------|
   | `_sensitive: true` | Treat the entire response as sensitive — never echo it. |
   | `_flow: "azure_delegated_obo"` | Confirms this is the right rule file. |
   | `client_id` | Export as `<CONNECTION_PREFIX>_CLIENT_ID` |
   | `client_secret` | Export as `<CONNECTION_PREFIX>_CLIENT_SECRET` |
   | `tenant_id` | Export as `AZURE_TENANT_ID` |
   | `target_api_app_id` | The downstream resource's Application ID. |
   | `msal_scopes` | **Export as `<CONNECTION_PREFIX>_MSAL_SCOPES` (comma-separated). This is the ONLY correct value for MSAL.** |
   | (the `slug` from step 1, not part of this response) | **Also export as `<CONNECTION_PREFIX>_CONNECTION_SLUG`.** The worker registers redirect URIs as `/api/auth/callback/<slug>` for every connection — your code MUST derive `CALLBACK_PATH` from this env var (see "MSAL setup and routes" below), never a bare `/api/auth/callback`, or sign-in fails with `AADSTS50011: redirect URI mismatch`. |

3. Replace `<CONNECTION_PREFIX>` with the connection's `envPrefix` from the platform admin (e.g. `STORAGE`, `ARM`, `MYAPI`). If not set, ask the user — never invent a prefix.

4. Export them into the shell that runs the dev server, then start the dev server. Credentials stay **in memory only** — never write them to `.env`, `.env.local`, or any file.

5. If the dev server shell restarts, fetch from MCP again.

**Sensitive-response handling:** the response includes `_sensitive: true` and `_handling: "write-to-env-only"` markers. Never echo the raw response, never commit it, never paste it into chat. Refer to values via `${CONNECTION_PREFIX_CLIENT_SECRET}` only.

### About `MSAL_SCOPES`

The MSAL scope determines the **audience** (`aud` claim) of the token. Azure resources only accept tokens whose `aud` matches their App ID. If you pick the wrong scope, you'll get one of:

- `401 Unauthorized` from a custom/internal API or APIM
- `AuthorizationPermissionMismatch` from Azure Storage
- `AuthenticationFailed` from Cosmos DB
- `Forbidden` with no clear reason from many PaaS services

**Correct value**: exactly what the MCP returns in `msal_scopes`. Examples per resource:

| Resource | `msal_scopes` example |
|----------|----------------------|
| Internal API behind APIM | `api://<api-app-id>/user_impersonation` |
| Azure ARM | `https://management.azure.com/user_impersonation` (or `.default`) |
| Azure Storage | `https://storage.azure.com/.default` |
| Azure Key Vault | `https://vault.azure.net/.default` |
| Azure SQL | `https://database.windows.net/.default` |
| Azure Cosmos DB | `https://cosmos.azure.com/.default` |
| Microsoft Graph (Outlook/OneDrive/SharePoint) | e.g. `https://graph.microsoft.com/Mail.ReadWrite`, `https://graph.microsoft.com/Calendars.ReadWrite`, `https://graph.microsoft.com/Files.ReadWrite`, `https://graph.microsoft.com/Sites.ReadWrite.All` — exactly what MCP returns; never compose these by hand |

**DO NOT USE `User.Read`** — for a non-Graph connection that's a Microsoft Graph scope and produces a token the target resource will reject. (A `azure_graph_delegated` connection is the one case where a Graph scope IS correct — but always the specific scope MCP returns for that connection, never the generic sign-in `User.Read`.)

You do NOT list `openid`, `profile`, `email`, or `offline_access` explicitly — MSAL adds those automatically when you request a resource scope.

### Forbidden behaviors

- Do not add code to "handle missing credentials gracefully" — call MCP.
- Do not ask the user to paste tokens, client IDs, secrets, or tenant IDs.
- Do not guess scopes (`User.Read`, `common`, `organizations`, `changeme`) — they will fail.
- Do not write credentials to `.env`, `.env.local`, `.env.example`, or any file.
- Do not skip MCP because "it might not be available" — it's installed by `Install.command`.
- Do not hardcode the OAuth callback path as `/api/auth/callback` (no slug). It must be `/api/auth/callback/<connection-slug>` — see "MSAL setup and routes" below. A bare or wrong-slug path produces `AADSTS50011: redirect URI mismatch`.
- Do not write extensionless relative imports. The app is **ESM** (`package.json` `"type": "module"`); Node ESM requires a file extension and `tsc` does not add it, so `from "./lib/auth/isEasyAuth"` crashes at runtime with `ERR_MODULE_NOT_FOUND`. Every relative `import`/`export` must end in `.js` (e.g. `./lib/auth/isEasyAuth.js`), even though the source is `.ts`.

### If MCP returns no `msal_scopes`

The platform admin has not configured `target-api-app-id` or `target-api-scopes`. **Stop. Tell the user** to ask the admin to fill those fields on the connection in `/admin/connections` before you proceed. Never guess.

---

## How Authentication Works

In **local development** the app runs MSAL's auth-code flow against the per-connection app reg the platform's worker created:

1. **Your app authenticates the user** with MSAL using `client_id`, `client_secret`, `tenant_id`, and `msal_scopes`.
2. **MSAL returns an access token** whose `aud` matches the downstream resource.
3. **Your app calls the downstream resource** with `Authorization: Bearer <token>`.
4. The resource validates the token (audience, signature, expiry, scopes) and processes the call as the signed-in user.

In **production** the Container App runs behind Azure Easy Auth, which signs the user in once with OIDC + `offline_access` and exposes a refresh token on every request as `x-ms-token-aad-refresh-token`. The app spends that refresh token at request time for a per-resource access token via MSAL's `acquireTokenByRefreshToken`, caches the result per `(user_oid, scope)`, and calls the downstream resource with `Authorization: Bearer <token>`. **No OBO call**, no auth-code flow in the prod request path, no second sign-in for the user. See "Production — Seamless SSO via Easy Auth (refresh-token silent acquire)" below for the full code shape and the rationale (this is what makes a project with TWO delegated connections to different resources work — Easy Auth's `loginParameters` cannot mint a single multi-resource token).

This pattern works the same way whether the downstream is your own internal API, ARM, Storage, Cosmos, or any other AAD-backed service. Only the scope value differs.

## Local Dev Network Policy — No Sandbox, No Proxy (MANDATORY)

**When running this project locally (`npm run dev`, or any script that starts the dev server), you MUST NOT enable Cursor/Claude sandboxed-terminal execution and you MUST NOT route the dev server's outbound traffic through a proxy.** This applies to:

- Cursor: command-palette **"Toggle Terminal Sandbox"** must be OFF for terminals that run the dev server, OBO login, or the OAuth code exchange.
- Claude Code: the `sandbox` flag on any tool invocation that starts the dev server or executes the OAuth flow must be OFF (default). Do not wrap `npm run dev` in a sandboxed shell.
- OS / shell: do not export `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, or `NODE_EXTRA_CA_CERTS` for the dev-server process unless the user has explicitly told you to. The corporate VPN is transparent and does not need any of these.

### Why — read this before "helpfully" turning a sandbox on

The OAuth authorization-code flow is:

1. `GET /api/auth/login` → your code generates the Entra authorize URL and redirects the browser.
2. The browser lands on `login.microsoftonline.com`, the user signs in, Entra redirects the browser back to `http://localhost:4747/api/auth/callback/<connection-slug>` (or one of the `127.0.0.1:4747` / `127.0.0.2:4747` aliases the worker registered on the app reg).
3. The dev server receives the `code` query param and POSTs to `login.microsoftonline.com/<tenant>/oauth2/v2.0/token` to exchange it for an access token.

A sandboxed terminal breaks step 3 by intercepting outbound network calls — the token exchange never reaches Entra and the user sees `ECONNREFUSED` / `ETIMEDOUT` / `invalid_client`. A proxy breaks step 2 by rewriting `localhost` to a proxy hostname that isn't in the app reg's redirect URIs — the user sees `AADSTS50011: redirect URI mismatch`. Both failure modes look like our code is broken, but the fix is always the same: run the dev server in a plain terminal, no sandbox, no proxy.

### If the user has already hit this

- `invalid_client` / `unauthorized_client` at the token endpoint, with `ECONNREFUSED` or `ETIMEDOUT` in server logs → sandbox/proxy is eating the outbound call. Tell the user to disable sandbox on the dev-server terminal and retry; do not patch code.
- `AADSTS50011: redirect URI mismatch` → proxy rewrote the redirect host, or the user changed `BASE_URL`. The worker already registers `http://localhost:4747`, `http://127.0.0.1:4747`, and `http://127.0.0.2:4747` on the app reg for local dev — if the error names any other host, the proxy is rewriting it. Disable the proxy, do not add more redirect URIs.

### Do not

- Do not "work around" a sandbox by re-implementing OAuth over a mocked transport.
- Do not add code paths that detect a proxy and switch to a different flow — there is no different flow that works.
- Do not ask the platform admin to register a proxy-rewritten redirect URI — that's a security footgun.

## Implementation (Node.js example)

### Trust the proxy and derive redirect URIs from the request

The Container App ingress sits in front of your container in prod and sets `X-Forwarded-Host` / `X-Forwarded-Proto` to the public FQDN and scheme. Locally there is no proxy. The same code must produce the right redirect URI in both environments — and **must NOT depend on a `BASE_URL` env var**. The platform's generic env-loop copies `.env.example` entries verbatim into Key Vault and binds them as Container App env vars; an agent who writes `BASE_URL=http://localhost:5000` in `.env.example` for "local dev" turns the prod app into a localhost-redirect machine, and Entra rejects with `AADSTS50011: redirect URI mismatch`.

```javascript
import express from "express";
const app = express();
app.set("trust proxy", true);

function buildRedirectUri(req, callbackPath) {
  const proto =
    (req.headers["x-forwarded-proto"] || "").toString().split(",")[0].trim() ||
    req.protocol ||
    "http";
  const host =
    (req.headers["x-forwarded-host"] || "").toString().split(",")[0].trim() ||
    req.get("host");
  if (!host) throw new Error("Cannot derive redirect URI: no Host header");
  return `${proto}://${host}${callbackPath}`;
}
```

**Rules for `BASE_URL`:**

- Do NOT add `BASE_URL` to `.env.example` for prod-touching code paths. The platform's env-loop will copy it into the Container App.
- If `BASE_URL` is genuinely useful for non-OAuth, local-only purposes, gate every read on `!isEasyAuth(req)` so it never affects a prod redirect.
- Every OAuth `redirectUri:` MUST be derived from `buildRedirectUri(req, ...)`.

### MSAL setup and routes

**The callback path MUST be derived from the connection's slug — never hardcode `/api/auth/callback`.** The platform registers redirect URIs on the app reg following the pattern `/api/auth/callback/<connection-slug>` for **every** connection, single or multi (confirmed by the worker job's own `CALLBACK_PATH_PATTERN=/api/auth/callback/{slug}` env var — there is no bare, slug-less form). Get the slug from `list_connections` (matching by `providerType`, not a hardcoded literal) — hardcoding a bare `/api/auth/callback`, or any literal slug that doesn't match this project's actual connection, produces `AADSTS50011: redirect URI mismatch`.

```javascript
import { ConfidentialClientApplication } from "@azure/msal-node";

const CONNECTION_SLUG = process.env.MYRES_CONNECTION_SLUG;
if (!CONNECTION_SLUG) {
  throw new Error(
    "MYRES_CONNECTION_SLUG must be set. Discover it via MCP `list_connections` — never hardcode it.",
  );
}
const CALLBACK_PATH = `/api/auth/callback/${CONNECTION_SLUG}`;

const msalClient = new ConfidentialClientApplication({
  auth: {
    clientId: process.env.MYRES_CLIENT_ID,
    clientSecret: process.env.MYRES_CLIENT_SECRET,
    authority: `https://login.microsoftonline.com/${process.env.AZURE_TENANT_ID}`,
  },
});

const msalScopes = (process.env.MYRES_MSAL_SCOPES || "")
  .split(",").map((s) => s.trim()).filter(Boolean);

if (msalScopes.length === 0) {
  throw new Error(
    "MYRES_MSAL_SCOPES must come from MCP — never use User.Read or hardcode.",
  );
}

app.get("/api/auth/login", async (req, res) => {
  const url = await msalClient.getAuthCodeUrl({
    scopes: msalScopes,
    redirectUri: buildRedirectUri(req, CALLBACK_PATH),
  });
  res.redirect(url);
});

app.get(CALLBACK_PATH, async (req, res) => {
  const r = await msalClient.acquireTokenByCode({
    code: req.query.code,
    scopes: msalScopes,
    redirectUri: buildRedirectUri(req, CALLBACK_PATH),
  });
  req.session.account = r.account;
  req.session.accessToken = r.accessToken;
  res.redirect("/");
});
```

## Production — Seamless SSO via Easy Auth (refresh-token silent acquire)

In production, the Container App runs behind Azure Easy Auth. The user signs in ONCE with the OIDC baseline (`openid profile email offline_access`) — silently if they already have an Entra SSO session — and Easy Auth populates the token store with an id_token, an access_token (audience = Easy Auth app reg, used for `/.auth/me` only), and a **refresh_token**. The platform has already wired delegated permissions + tenant-wide admin consent on the Easy Auth app reg for every target API the project uses, so the refresh_token is sufficient to silently mint per-resource access tokens at runtime. **The app spends `x-ms-token-aad-refresh-token` for one access token per resource on demand via MSAL's `acquireTokenByRefreshToken`, caches each result per `(user_oid, scope)`, and forwards the token to the downstream resource. No OBO call, no auth-code redirect, no second sign-in.**

This is what makes multi-target projects work. A project with two delegated connections (e.g. backoffice-prod + backoffice-staging, or backoffice + storage + cosmos) cannot pack multiple resource audiences into a single Easy Auth `loginParameters.scope=`; an Entra access token has exactly one `aud` and `/authorize` rejects multi-resource scope strings with "We couldn't sign you in" / `AADSTS28000` / `invalid_resource`. Refresh-token silent acquire sidesteps this entirely — one sign-in, OIDC scopes only, then per-resource tokens minted on demand.

**Detecting production — use the `isEasyAuth(req)` helper, not the env var directly.** Two independent signals indicate the request came through Easy Auth, and your code MUST treat **either** as positive:

1. `process.env.WEBSITES_AUTH_ENABLED === "True"` — set by the platform on Container Apps when Easy Auth is provisioned.
2. The request carries `x-ms-client-principal-id` — Easy Auth always injects this on authenticated requests; it cannot be spoofed because the addon terminates TLS in front of your container.

If the env var is ever missing on a deploy (worker bug, env-var drift, manual update that wiped it), every handler that inlines `WEBSITES_AUTH_ENABLED === "True"` silently falls through to the local-dev MSAL flow with `redirect_uri=http://localhost:5000/...` and the user gets `AADSTS50011: redirect URI mismatch`. The header check is the safety net.

```javascript
function isEasyAuth(req) {
  return (
    process.env.WEBSITES_AUTH_ENABLED === "True" ||
    Boolean(req.header("x-ms-client-principal-id"))
  );
}
```

**Use `isEasyAuth(req)` — not the env var directly — in every place that branches between prod and local dev:** `getAccessToken`, `/api/auth/login`, `/api/auth/me`, and any other auth-aware route.

**Headers injected by Easy Auth** (on every request):
- `x-ms-client-principal-id` — user's Entra OID (per-user cache keys / logging)
- `x-ms-client-principal-name` — user's UPN (audit / display only)
- `x-ms-token-aad-id-token` — id_token, `aud = <Easy Auth app reg clientId>`. Used by `/api/auth/me` to surface user info; never sent to a downstream resource.
- `x-ms-token-aad-access-token` — access token with `aud = <Easy Auth app reg clientId>` (NOT a target-resource token). Available for `/.auth/me` introspection only; do NOT forward it to a downstream resource — its `aud` won't match.
- `x-ms-token-aad-refresh-token` — **the input to `acquireTokenByRefreshToken`. Spend this for per-resource access tokens at runtime.**

### Why refresh-token silent acquire (read this before "fixing" anything)

The platform holds Easy Auth's `loginParameters` to OIDC baseline only:

```
scope=openid profile email offline_access
```

Per-target-API scopes are deliberately NOT in this string. An Entra access token has exactly one `aud` claim, so `/authorize` cannot mint a single token for `api://<bo-prod>` AND `api://<bo-staging>` AND `https://vault.azure.net` from one sign-in. Earlier attempts that crammed multiple resource scopes into `loginParameters` produced "We couldn't sign you in" / `AADSTS28000` / `invalid_resource` for any project with two or more delegated connections (May 2026 incident).

Instead:

1. The platform grants tenant-wide admin consent on the Easy Auth app reg for every target API the project uses (`oauth2PermissionGrant` with `consentType: AllPrincipals`). This is what makes the refresh-token exchange silent — no consent prompt fires.
2. Easy Auth issues a refresh_token at sign-in (because `offline_access` is in `loginParameters`) and exposes it as `x-ms-token-aad-refresh-token`.
3. The app calls `msalClient.acquireTokenByRefreshToken({ refreshToken, scopes: ["api://<target>/<scope>"] })` per-target at request time. Each call mints a single well-formed access token with the right `aud` and the user's role/scope claims for that resource.
4. The token is cached per `(user_oid, scope)` until ~60s before its `exp` so we don't burn a `/token` call on every request.

Calling `acquireTokenOnBehalfOf` on the refresh-token-acquired token would still fail (`AADSTS500131`), and there is no need to: the refresh-token exchange already produces a target-audience token. **The fix is to not call OBO.**

### Request handler — refresh-token silent acquire (with per-(user, scope) cache)

The platform re-points `<PREFIX>_CLIENT_ID` and `<PREFIX>_CLIENT_SECRET` to the Easy Auth app reg's credentials in prod, so MSAL is acting as that confidential client when it talks to Entra's `/token`. The refresh_token is bound to the same client, and consent for the target resource was granted at deploy time.

```javascript
const tokenCache = new Map(); // key: `${user_oid}::${scope}`, value: { token, exp }

function decodeJwtExp(jwt) {
  const parts = jwt.split(".");
  if (parts.length < 2) return 0;
  try {
    const payload = JSON.parse(
      Buffer.from(
        parts[1].replace(/-/g, "+").replace(/_/g, "/"),
        "base64",
      ).toString("utf8"),
    );
    return typeof payload.exp === "number" ? payload.exp : 0;
  } catch {
    return 0;
  }
}

async function getAccessToken(req, { scope } = {}) {
  // `scope` is the single target-resource scope, e.g.
  //   "api://<target-api-app-id>/access_as_user"
  //   "https://vault.azure.net/.default"
  // Multi-connection apps pass it explicitly; single-connection apps fall
  // back to msalScopes[0].
  const targetScope = scope ?? msalScopes[0];
  if (!targetScope) {
    throw Object.assign(new Error("login_required"), { code: "login_required" });
  }

  if (isEasyAuth(req)) {
    const userOid = req.header("x-ms-client-principal-id");
    if (!userOid) {
      throw Object.assign(new Error("token_store_disabled"), {
        code: "token_store_disabled",
      });
    }

    const cacheKey = `${userOid}::${targetScope}`;
    const now = Math.floor(Date.now() / 1000);
    const hit = tokenCache.get(cacheKey);
    if (hit && hit.exp > now + 60) return hit.token;

    const refreshToken = req.header("x-ms-token-aad-refresh-token");
    if (!refreshToken) {
      // Easy Auth is in front but the token store hasn't been hydrated
      // yet (or `offline_access` isn't in loginParameters). See
      // "Token-store hydration" below.
      throw Object.assign(new Error("token_store_disabled"), {
        code: "token_store_disabled",
      });
    }

    let result;
    try {
      result = await msalClient.acquireTokenByRefreshToken({
        refreshToken,
        scopes: [targetScope],
      });
    } catch (e) {
      // AADSTS65001 (consent missing), AADSTS70011 (invalid scope),
      // AADSTS50105 (user not assigned), cross-tenant errors — all wrap
      // here. Bubble as login_required so the route layer redirects
      // through /.auth/login/aad to force a fresh consent + token-store
      // hydration.
      throw Object.assign(new Error("login_required"), { code: "login_required", cause: e });
    }
    if (!result?.accessToken) {
      throw Object.assign(new Error("login_required"), { code: "login_required" });
    }

    tokenCache.set(cacheKey, {
      token: result.accessToken,
      exp: decodeJwtExp(result.accessToken),
    });
    return result.accessToken;
  }

  // Local dev — MSAL auth-code session flow.
  await ensureAccessToken(req);
  if (!req.session?.accessToken) {
    throw Object.assign(new Error("login_required"), { code: "login_required" });
  }
  return req.session.accessToken;
}
```

The cache is module-scoped (a single `Map` per process). Container Apps deploys with `minReplicas: 1`, so this is the right granularity — a single user's token is reused across requests on the same replica until ~60s before expiry. If you ever scale out, each replica caches independently (correct, slightly less efficient — `N` extra `/token` calls in the worst case).

### Token-store hydration — the first-load bounce

Even with `tokenStore.enabled: true`, Easy Auth's silent SSO populates the principal headers (the user is identified) but does **not** materialise `x-ms-token-aad-refresh-token` until the user has been through `/.auth/login/aad` explicitly at least once in this browser session. So the very first call to a protected endpoint after the user opens the app will hit `getAccessToken` with no refresh token, throw `token_store_disabled`, and bubble up as a structured 502.

The fix is a one-time auto-redirect on the client, loop-protected with `sessionStorage`. After the bounce, `tokenStore` is populated and every subsequent call works.

> **Note (durable token store):** the platform backs Easy Auth's token store with blob storage, so `token_store_disabled` no longer occurs from a cold start / idle / scale-to-zero — the refresh token survives restarts. Keep this bounce (still correct for the genuinely-first sign-in). A **persistent** `token_store_disabled` now means an expired token-store SAS (platform side) or a genuinely expired/revoked refresh token (→ real re-auth), not sidecar dehydration. Triage: `/api/_diag/easyauth` (`hasRefreshToken:false`).

```javascript
// Server-side — structured 502 on the protected endpoint.
app.get("/api/<your-protected-resource>", async (req, res) => {
  try {
    const token = await getAccessToken(req);
    // ...call target resource with Authorization: Bearer ${token}...
  } catch (e) {
    if (e.code === "token_store_disabled") {
      return res.status(502).json({
        error: "easy_auth_token_missing",
        reason: "token_store_disabled",
        detail:
          "Easy Auth principal is present but x-ms-token-aad-access-token is empty. " +
          "User must be redirected through /.auth/login/aad once to hydrate the token store.",
      });
    }
    if (e.code === "login_required") return res.redirect("/api/auth/login");
    return res.status(502).json({ error: "upstream_failed" });
  }
});
```

```javascript
// Client-side — auto-redirect once, loop-protected.
async function loadProtected() {
  const res = await fetch("/api/<your-protected-resource>", { credentials: "same-origin" });
  if (res.status === 502) {
    const body = await res.json().catch(() => ({}));
    if (body.reason === "token_store_disabled") {
      if (!sessionStorage.getItem("autoLoginAttempted")) {
        sessionStorage.setItem("autoLoginAttempted", "1");
        const here = encodeURIComponent(location.pathname + location.search);
        location.replace(`/api/auth/login?return=${here}`);
        return;
      }
      stopAutoRefresh();
      showHardErrorModal({ title: "Authentication failed", detail: body.detail });
      return;
    }
  }
  if (res.ok) {
    sessionStorage.removeItem("autoLoginAttempted");
    state.hasRealData = true;
    // ...render data...
  }
  // ...other branches in §"Error handling" below...
}
```

### `/api/auth/login` accepts a safe `return` URL

```javascript
app.get("/api/auth/login", (req, res) => {
  const raw = typeof req.query.return === "string" ? req.query.return : "/";
  const safeReturn =
    raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
  if (isEasyAuth(req)) {
    return res.redirect(`/.auth/login/aad?post_login_redirect_url=${encodeURIComponent(safeReturn)}`);
  }
  msalClient
    .getAuthCodeUrl({
      scopes: msalScopes,
      redirectUri: buildRedirectUri(req, CALLBACK_PATH),
      state: safeReturn,
    })
    .then((url) => res.redirect(url))
    .catch((err) => res.status(500).json({ error: "auth_url_failed", detail: err.message }));
});
```

### Forbidden in production (you will break OAuth if you do these)

- Do **not** call `acquireTokenOnBehalfOf` in the prod request path. The platform-managed flow now uses `acquireTokenByRefreshToken` instead — it produces a target-audience token directly without the audience-mismatch problem OBO has when `<PREFIX>_CLIENT_ID` is re-pointed at the Easy Auth app reg.
- Do **not** forward `x-ms-token-aad-access-token` verbatim to a downstream resource. After the May 2026 multi-target fix, that header's `aud` is the Easy Auth app reg (because `loginParameters` only requests OIDC scopes) — sending it to APIM, Storage, etc. produces `401 No Token` / audience-mismatch. Always go through `getAccessToken(req, { scope })` and let it spend the refresh token for a per-resource token.
- Do **not** start an MSAL auth-code flow inside the prod request handler — Easy Auth has already authenticated the user. A second sign-in causes a redirect loop or `AADSTS50011: redirect URI mismatch`.
- Do **not** read `x-ms-token-aad-id-token` and treat it as the access token. The id_token's `aud` is the Easy Auth app reg, not your target resource.
- Do **not** add `<PREFIX>_CLIENT_ID`/`_SECRET` to any token call beyond the platform-shipped helpers. The platform re-points those env vars in prod at the Easy Auth app reg's credentials so the refresh-token exchange works; a hand-rolled call that uses them for OBO or auth-code in prod will look subtly correct but produce wrong audiences.
- Do **not** set `BASE_URL=http://localhost:...` (or any other localhost URL) in `.env.example`. The platform's generic env-loop copies `.env.example` entries to Key Vault and binds them as Container App env vars; a localhost `BASE_URL` becomes the live `BASE_URL` in prod. Use `buildRedirectUri(req, ...)`.
- Do **not** auto-redirect on 403 from the target resource. The user is signed in correctly; re-auth never grants a missing role. Show a permanent access-denied modal and stop background refreshes.
- Do **not** overwrite `state.<your-data>` with demo data in any failure path that runs after `state.hasRealData` is `true` (see refresh resilience below).

### Auth-aware routes in prod — `/api/auth/me`, `/api/auth/logout`, and the frontend gate

The most common Easy-Auth-vs-MSAL bug is **NOT** in `getAccessToken` — it's in the auth-aware routes the agent invents next to it. The user opens the deployed app, the frontend calls `GET /api/auth/me`, that route returns `401`, the frontend renders a "Sign in to continue" card, the user clicks the button, and the app starts a local-dev MSAL flow with `redirectUri=http://localhost:5000/...`. Entra rejects the redirect URI and the user sees `AADSTS50011`. **All of this is unnecessary and broken** — Easy Auth has already signed the user in before the request reached `/api/auth/me`. The frontend should never see a 401, never render a sign-in card, and never call `/api/auth/login`.

The rule is simple: in prod, the app delegates **all** sign-in / sign-out / identity to Easy Auth's own routes (`/.auth/login/aad`, `/.auth/logout`, `/.auth/me`). In local dev, the app's own MSAL routes handle it. `/api/auth/login` is shown above; the rest:

```javascript
app.get("/api/auth/logout", (req, res) => {
  if (isEasyAuth(req)) {
    return res.redirect("/.auth/logout?post_logout_redirect_uri=/");
  }
  req.session?.destroy?.(() => res.redirect("/"));
});

// /api/auth/me — always include `isProd` so the frontend can suppress
// the "Sign in" banner when Easy Auth is in front of us.
app.get("/api/auth/me", (req, res) => {
  if (isEasyAuth(req)) {
    return res.json({
      isProd: true,
      authenticated: true,
      oid: req.header("x-ms-client-principal-id"),
      upn: req.header("x-ms-client-principal-name"),
      source: "easy-auth",
    });
  }
  if (!req.session?.account) {
    return res.status(401).json({ isProd: false, authenticated: false, source: "msal" });
  }
  res.json({
    isProd: false,
    authenticated: true,
    oid: req.session.account.idTokenClaims?.oid,
    upn: req.session.account.username,
    source: "msal",
  });
});
```

**Frontend gate (the `<Sign in to continue>` card):** the frontend MUST treat `/api/auth/me` returning **200 with `authenticated: true`** as "show the dashboard, don't render a sign-in card." If `isProd: true` is in the response, the frontend MUST also `.remove()` the in-app sign-in banner element entirely — even briefly rendering it before the gate resolves looks like a bug. A 401 from `/api/auth/me` happens **only in local dev**. In prod, if the gate ever sees a 401 the addon is broken — surface the error directly, do **not** redirect to `/api/auth/login`.

If any UI element is conditionally `.remove()`'d when `isProd: true`, every later access to that element MUST be null-safe — `const b = $("authBanner"); if (b) b.hidden = false;` — or any subsequent re-render will throw `TypeError: Cannot set properties of null`.

### Network resilience — wrap target-resource calls in a single helper

Container App egress to internal corporate FQDNs is occasionally lossy. Wrap every target-resource call in a single helper that retries once on transient network errors and uses a per-attempt `AbortController` (so a stuck connection on attempt 1 does not poison attempt 2):

```javascript
async function callTarget(req, path, { token, method = "GET", body } = {}) {
  const url = `${process.env.<PREFIX>_API_BASE_URL}${path}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    "X-Correlation-ID": req.header("x-correlation-id") || crypto.randomUUID(),
  };
  if (body) headers["Content-Type"] = "application/json";

  for (let attempt = 0; attempt < 2; attempt++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 30_000);
    try {
      return await fetch(url, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: ac.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const isNetwork = err.name === "TypeError" || err.name === "AbortError";
      if (!isNetwork || attempt === 1) throw err;
      await new Promise((r) => setTimeout(r, 600));
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("callTarget exhausted retries");
}
```

### Error handling — 401 vs 403 vs transient (different responses, deliberately)

These status codes have **different** correct responses. Conflating them produces login loops and broken dashboards.

- `401` — Auth might be fixable by re-auth. Bounce ONCE through `/api/auth/login?return=<path>` with a `sessionStorage.autoLoginAttempted` guard. If the flag is already set, treat as a hard error: `stopAutoRefresh()` and show a permanent error modal.
- `403` — Auth is fine; user lacks the role. **Never auto-redirect on 403.** Show a permanent access-denied modal with the upstream `correlationId`. Call `stopAutoRefresh()`.
- `404` — Resource not found. Do not retry. Show contextual feedback.
- `429` — Rate limited. Honor `Retry-After`.
- `502 { reason: "token_store_disabled" }` — genuinely-first-load token-store hydration. Bounce once (same loop guard as 401). With the durable blob-backed token store this no longer recurs on cold start / idle; if it persists, suspect an expired token-store SAS (platform side) or a dead refresh token.
- `502` / `503` / `504` (any other body) — transient. The server-side `callTarget` already retries once with backoff. On the client, route through `handleTransient(err)` — keep last-good data if `state.hasRealData` is `true`, fall back to demo data only on the very first paint.

### Refresh resilience — never overwrite real data with mock on a transient blip

A periodic auto-refresh that wipes `state.<your-data> = generateDemo()` on every failure path will flicker fake data into the dashboard on every gateway hiccup. Track whether you've ever had real data, and on transient failures keep the last-good state:

```javascript
const state = {
  data: [],
  hasRealData: false,
  refreshTimer: null,
};

function handleTransient(err) {
  if (state.hasRealData) {
    showToast({ kind: "warning", message: `Connection blip — keeping last data (${err.message})`, autoDismissMs: 4000 });
    return;
  }
  state.data = generateDemo();
  renderDashboard();
}

function startAutoRefresh() { state.refreshTimer = setInterval(loadProtected, 60_000); }
function stopAutoRefresh() {
  if (state.refreshTimer) clearInterval(state.refreshTimer);
  state.refreshTimer = null;
}
```

**Rules:**

- `state.hasRealData = true` is set in **exactly one place**: the 200 OK branch of the load function.
- `handleTransient` MUST NOT overwrite `state.data` if `state.hasRealData` is already `true`.
- `stopAutoRefresh()` MUST be called from any hard-error modal's open path (403, exhausted-auth, easy-auth-broken).

### Diagnostics endpoint — `/api/_diag/easyauth`

Expose a no-secrets diagnostics endpoint so future debugging is one curl away. Auth-required, no token bodies, no client secrets:

```javascript
app.get("/api/_diag/easyauth", (req, res) => {
  if (!isEasyAuth(req)) {
    return res.status(401).json({ error: "easy_auth_not_engaged" });
  }
  res.json({
    isProd: true,
    hasPrincipal: Boolean(req.header("x-ms-client-principal-id")),
    hasIdToken: Boolean(req.header("x-ms-token-aad-id-token")),
    hasRefreshToken: Boolean(req.header("x-ms-token-aad-refresh-token")),
    expectedScopes: msalScopes,
    websitesAuthEnabled: process.env.WEBSITES_AUTH_ENABLED === "True",
    cacheSize: tokenCache.size,
  });
});
```

**Never expose:** the refresh token, the access token, secrets, the full `process.env`.

### What the platform does at deploy time (so you don't have to)

- Configures Easy Auth: `tokenStore.enabled: true` + `loginParameters: ["scope=openid profile email offline_access"]` (OIDC baseline ONLY — no per-resource scopes; per-resource tokens are minted at runtime). The `offline_access` scope is what makes Entra issue the refresh token that `x-ms-token-aad-refresh-token` carries.
- For **every** delegated connection the project uses, wires `requiredResourceAccess` on the Easy Auth app reg + grants tenant-wide admin consent (`oauth2PermissionGrant` with `consentType: AllPrincipals`). This is what makes `acquireTokenByRefreshToken` succeed at runtime without a consent prompt — for any number of connections in the same project.
- Re-points `<PREFIX>_CLIENT_ID`/`_SECRET` at the Easy Auth app reg's credentials in prod, so MSAL is acting as that confidential client when it spends the refresh token at `/token`.

### Cross-tenant connections

When a connection is linked to a `ForeignTenant`, the Easy Auth app reg has no consent grant in the foreign tenant, so the refresh-token exchange fails with `AADSTS65001` / `AADSTS50000`-series. MCP's `get_credentials` returns `_flow_prod: "msal_auth_code"` for these connections, and the deploy route marks them `skipReason: "cross-tenant connection — uses MSAL fallback"` in `enableEasyAuthOboForTargets` (no consent is granted on the Easy Auth app reg).

For these connections, the request handler must run a separate MSAL auth-code flow against the foreign-tenant app reg the platform's worker created. The handler uses `buildRedirectUri(req, ...)` — same code as local dev — and the platform pre-registers both the prod callback (`https://<app>.azurecontainerapps.io/api/auth/callback/<connection-slug>`) and the local-dev loopback variants on the foreign-tenant app reg. `getAccessToken` for cross-tenant connections falls through to the local-dev branch (`req.session.accessToken`) because that branch already runs MSAL against the foreign-tenant authority correctly in both environments.

**Env vars**: `<PREFIX>_CLIENT_ID`, `<PREFIX>_CLIENT_SECRET`, `AZURE_TENANT_ID`, `<PREFIX>_MSAL_SCOPES` are read from Key Vault via Managed Identity in production. MCP is not involved after deployment — the same env vars are populated; the code path branches on `isEasyAuth(req)`.

## Security

- HTTPS only.
- Never log access tokens.
- Request only the scopes your feature needs.
- Never forward the user's raw JWT to unrelated downstream services.
- Never commit secrets — they live in Key Vault.

---

## azure-graph-connection

# Microsoft Graph — Delegated Connection

Use this rule when the connection's `providerType` is `azure_graph_delegated`. The user signs in with AAD; your app calls Microsoft Graph (`https://graph.microsoft.com`) on the user's behalf, acting with that user's own Outlook/OneDrive/SharePoint permissions. There is no token exchange and no separate app registration — this is the same plain delegated pattern as Storage/Cosmos/SQL/Key Vault.

For the generic delegated flow + MSAL setup, see `azure-entra-delegated-connection.mdc`.

## Graph-specific MCP fields

- `target_api_app_id` = `00000003-0000-0000-c000-000000000000` (the well-known Microsoft Graph app id).
- `msal_scopes` — one or more of, depending on which Graph connection this is:
  - Outlook: `https://graph.microsoft.com/Mail.ReadWrite`, `https://graph.microsoft.com/Calendars.ReadWrite`
  - OneDrive: `https://graph.microsoft.com/Files.ReadWrite`
  - SharePoint: `https://graph.microsoft.com/Sites.ReadWrite.All`

If `msal_scopes` is empty, ask the platform admin to set `target-api-scopes` on the connection.

## Use the Graph SDK client — don't hand-roll `fetch` calls

Wrap the access token in `@microsoft/microsoft-graph-client` instead of calling `graph.microsoft.com` directly — the SDK handles pagination (`@odata.nextLink`), retries, and request building. Wire it through the same `getAccessToken(req, { scope })` helper `azure-entra-delegated-connection.mdc` documents. **Do not** ship prebuilt helper functions like `sendMail()` / `listEvents()` — call the SDK's fluent API directly for whatever the app needs:

```javascript
import { Client } from "@microsoft/microsoft-graph-client";

function graphClientFor(req, scope) {
  return Client.init({
    authProvider: async (done) => {
      try {
        const token = await getAccessToken(req, { scope });
        done(null, token);
      } catch (e) {
        done(e, null);
      }
    },
  });
}

// scope = this connection's msal_scopes value, e.g. process.env.OUTLOOK_MSAL_SCOPES
const graph = graphClientFor(req, process.env.OUTLOOK_MSAL_SCOPES);
const messages = await graph.api("/me/messages").top(25).get();
```

Multiple Graph connections in one project (e.g. Outlook + SharePoint) means multiple scopes/audiences — pass the right `scope` per call, same as any other multi-connection project (see `multi-delegated-connections.mdc`).

## Common endpoints per connection

| Connection | Endpoint |
|---|---|
| Outlook Mail | `GET/POST /me/messages`, `POST /me/sendMail` |
| Outlook Calendar | `GET/POST /me/events` |
| OneDrive | `GET /me/drive/root/children`, `PUT /me/drive/items/{id}/content` |
| SharePoint | `GET /sites/{site-id}/drive/root/children`, `GET /sites?search=` |

## Errors

- `401 InvalidAuthenticationToken` → wrong scope or audience. Re-check the `*_MSAL_SCOPES` env var came from MCP, not a hardcoded `User.Read`.
- `403 Forbidden` (`AccessDenied` code) → user lacks permission on that mailbox/site (e.g. SharePoint site the user can't access). Never auto-redirect on 403 — see the generic rule's "Error handling" section.
- `429 Too Many Requests` → Graph rate limit. Honor the `Retry-After` header before your one retry (on top of, not instead of, `callTarget`'s generic `429`/`5xx` handling).
- `404` on a site/drive path → the resource doesn't exist or the user can't see it; do not retry.

## Production — Seamless SSO via Easy Auth (refresh-token silent acquire)

In production this app runs behind Easy Auth. The platform has granted the Easy Auth app reg tenant-wide admin consent for the connection's Graph scopes at deploy time, so `getAccessToken(req, { scope })` silently mints a Graph-audience access token via `acquireTokenByRefreshToken` at request time — **no OBO call, no second sign-in, no separate Graph app registration.**

Detect prod via `isEasyAuth(req)` and use the same `getAccessToken(req, { scope })` handler from `azure-entra-delegated-connection.mdc`. **Do NOT call `acquireTokenOnBehalfOf`** — it either fails with `AADSTS500131` or wastes a `/token` call on top of what `acquireTokenByRefreshToken` already produced.

## Security

- Never log message bodies, attachment content, or file contents from Graph responses.
- Request only the scopes this project's features actually need.
- Never forward the user's raw JWT to an unrelated downstream service.
