# infra

Local development infrastructure.

- `docker-compose.yml` — Postgres (pgvector image) + Redis on a shared custom bridge network `devorbyx`
- `init.sql` — first-run schema init (currently just the `vector` extension)

Service hostnames inside the compose network: `postgres`, `redis`. From a
containerized FastAPI/Bun service you'd use `DATABASE_URL=postgresql://devorbyx:devorbyx@postgres:5432/devorbyx`.