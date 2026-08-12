# db

Database access layer — owned **only** by the Bun backend (`api`).

Layering: web → api → database. The web app neither owns backend logic nor
touches the DB; `api` is the sole in-app service that reads/writes Postgres.

- **Decision pending:** Drizzle vs Prisma (see PRD — Postgres + pgvector).
- Migrations will live in `src/db/migrations/` and be driven by the chosen ORM.
- Connect string comes from `DATABASE_URL`.

Do **not** promote this to `packages/db` until the shared DB layer is actually
substantial (i.e. web or agent genuinely needs to own schema too). For now the
data shapes web needs come through `api`'s HTTP responses, typed via
`packages/contracts`.