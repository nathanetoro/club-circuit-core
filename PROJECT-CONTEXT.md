# Project Context — Settled at Generation Time

This file is the **authoritative record** of the choices made when this project was generated. Treat every value below as a fact about the project, not a preference to be re-litigated.

**You MUST NOT** ask the user to confirm, expand, or re-choose any of these. If a feature genuinely cannot be served by the wired connections or tech stack, say so explicitly and stop — do not improvise an alternative.

## Project

- **Name:** F1 management app
- **Tool:** Claude Code
- **Environment:** Windows

## Tech Stack

- (not specified)

## Security Posture

- pii

## Connections (Data Sources)

The following connections are wired into this project. They are the **only** data sources for any feature you build:

- `salesforce-prod`
- `databricks`
- `sharepoint`
- `onedrive`

Do not propose mock data, sample data, or alternative APIs (Datadog, PagerDuty, Sentry, custom REST, etc.) unless the user explicitly requests them in the same turn — and even then, mocks must live behind a flag, never as the default code path.

## Where the Detailed Rules Live

- Always-applied rules: the top of `AGENTS.md`
- On-demand deep guidance per connection: `skills/<connection>/SKILL.md`
- Project constitution / principles: `.specify/memory/constitution.md`
- Infra contract: `infra-manifest.json`

When a connection-specific question comes up, **load the matching skill before writing code**.

