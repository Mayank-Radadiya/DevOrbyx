# infra

Local development infrastructure.

- `docker-compose.yml` — Postgres 16 (with `pgvector` extension) + Redis 7 on a shared custom bridge network `devorbyx`
- `init.sql` — first-run schema init (`CREATE EXTENSION IF NOT EXISTS vector;`)
- `scripts/verify-postgres.sh` — verification startup script confirming container readiness & `pgvector` loading

## Connection Strings & Network Resolution

| Client Context | Hostname / Address | Full Database URL |
|---|---|---|
| **Host machine** (Local Bun, Next.js, FastAPI running directly) | `localhost:5432` | `DATABASE_URL=postgresql://devorbyx:devorbyx@localhost:5432/devorbyx` |
| **Docker container** (Services on `devorbyx` bridge network) | `postgres:5432` | `DATABASE_URL=postgresql://devorbyx:devorbyx@postgres:5432/devorbyx` |

## Quickstart & Verification

```bash
# Bring up local infrastructure
docker compose -f infra/docker-compose.yml up -d

# Verify PostgreSQL and pgvector extension
bun run db:verify
# or: bash infra/scripts/verify-postgres.sh
```