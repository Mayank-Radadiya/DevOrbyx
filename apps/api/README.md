# @devorbyx/api — Bun heavy backend (primary app backend)

**`api` is the orchestration and backend layer of DevOrbyx.** The web app is a
presentation client: it owns no backend logic and never touches the database.

Data flow:

```
web (Next.js) ──HTTP──▶ api (Bun) ───────────────────────────▶ postgres/pgvector
                            │
                            └──HTTP (OpenAPI contract)──▶ agent (FastAPI)
```

- `src/index.ts` — server entry (health probe). Router + routes land here next.
- `src/orchestration/` — event-driven workflows, approval gates (Gate 1 / Gate 2), SSE relay
- `src/db/` — ORM + migrations (sole DB owner; choice pending)
- Agent calls use the contract in `packages/contracts/openapi/agent-service.openapi.yaml`

Run: `bun run dev:api` (from repo root) or `bun --watch src/index.ts` (from here).