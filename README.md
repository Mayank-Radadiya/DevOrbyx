# DevOrbyx

Governance and trust layer for AI coding agents. See `task/devorbyx-prd.md` (PRD) and `task/Task.md` (build checklist).

## Stack — monorepo (bun workspaces)

| App | Path | Runtime | Role |
|---|---|---|---|
| web | `apps/web` | Next.js (App Router) | presentation only — no backend logic, no direct DB access |
| api | `apps/api` | Bun | primary backend + orchestration: SSE relay, approval gates, billing/spend, sole DB owner |
| agent | `apps/agent` | FastAPI (uv) | agent worker: Project Brain (RAG), tool loop, sandbox exec — independent of TS packages |

Layering: `web → api → database`, and `api → agent` via a pinned OpenAPI
contract. TS contracts live in `packages/contracts` (types + `openapi/`), shared
config in `packages/configs`, local infra in `infra/`. The Python agent mirrors
its own schemas and takes nothing from the TS packages.

## Quickstart

```bash
# JS/TS workspace + deps (at repo root)
bun install

# infra (Postgres+pgvector, Redis) — first run seeds infra/init.sql
docker compose -f infra/docker-compose.yml up -d

# each service
bun run dev:web
bun run dev:api
bun run dev:agent   # requires `uv` — cd apps/agent && uv sync
```

Copy `.env.example` → `.env` and fill in values. See each app's README for details.