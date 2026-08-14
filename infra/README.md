# infra

Local development infrastructure.

- `docker-compose.yml` — Postgres 16 (with `pgvector` extension) + Redis 7 on a shared custom bridge network `devorbyx`
- `init.sql` — first-run schema init (`CREATE EXTENSION IF NOT EXISTS vector;`)
- `scripts/verify-postgres.sh` — PostgreSQL & `pgvector` extension verification script
- `scripts/verify-redis.sh` — Redis container readiness verification script

## Connection Strings & Network Resolution

| Service | Client Context | Hostname / Address | Full Connection URL |
|---|---|---|---|
| **PostgreSQL** | Host machine | `localhost:5432` | `DATABASE_URL=postgresql://devorbyx:devorbyx@localhost:5432/devorbyx` |
| **PostgreSQL** | Docker container | `postgres:5432` | `DATABASE_URL=postgresql://devorbyx:devorbyx@postgres:5432/devorbyx` |
| **Redis** | Host machine | `localhost:6379` | `REDIS_URL=redis://localhost:6379` |
| **Redis** | Docker container | `redis:6379` | `REDIS_URL=redis://redis:6379` |

## Quickstart & Verification

```bash
# Bring up local infrastructure
docker compose -f infra/docker-compose.yml up -d

# Verify PostgreSQL and pgvector extension
bun run db:verify

# Verify Redis connection
bun run redis:verify
```