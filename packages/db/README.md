# @devorbyx/db

Shared DB layer, consumed by the Bun backend (`api`) — the sole DB owner.
Layering stays `web → api → database`; only `api` depends on this package.

Placeholder for now. **Decision pending:** Drizzle vs Prisma (see PRD —
Postgres + pgvector). Migrations, schema, and the client land here once chosen.
Data shapes the web app needs come through `api`'s HTTP responses, typed via
`packages/contracts` — so web never imports this package.
