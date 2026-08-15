# infra

Local development infrastructure.

- `docker-compose.yml` — Postgres 16 (with `pgvector` extension) + Redis 7 + Temporal Server (with UI) + HashiCorp Vault (dev mode) + LiteLLM Proxy on shared network `devorbyx`
- `litellm_config.yaml` — LiteLLM model routing definitions (Anthropic Claude, Google Gemini, OpenAI) with dynamic env var references
- `init.sql` — first-run schema init (`CREATE EXTENSION IF NOT EXISTS vector;`)
- `scripts/verify-postgres.sh` — PostgreSQL & `pgvector` extension verification script
- `scripts/verify-redis.sh` — Redis container readiness verification script
- `scripts/verify-temporal.sh` — Temporal gRPC server and workflow worker verification script
- `scripts/init-vault.sh` — HashiCorp Vault KV-v2 engine initializer and multi-environment seeder
- `scripts/verify-vault.sh` — HashiCorp Vault health and KV-v2 write/read verification script
- `scripts/verify-litellm.sh` — LiteLLM proxy health, model catalog, and multi-provider routing verification script
- `scripts/doppler-setup.sh` — Doppler CLI project creation and secret environment upload utility

## Connection Strings & Network Resolution

| Service             | Client Context   | Hostname / Address | Full Connection URL / Configuration                                    |
| ------------------- | ---------------- | ------------------ | ---------------------------------------------------------------------- |
| **PostgreSQL**      | Host machine     | `localhost:5432`   | `DATABASE_URL=postgresql://devorbyx:devorbyx@localhost:5432/devorbyx`  |
| **PostgreSQL**      | Docker container | `postgres:5432`    | `DATABASE_URL=postgresql://devorbyx:devorbyx@postgres:5432/devorbyx`   |
| **Redis**           | Host machine     | `localhost:6379`   | `REDIS_URL=redis://localhost:6379`                                     |
| **Redis**           | Docker container | `redis:6379`       | `REDIS_URL=redis://redis:6379`                                         |
| **Temporal Server** | Host machine     | `localhost:7233`   | `TEMPORAL_ADDRESS=localhost:7233` (Web UI at `http://localhost:8233`)  |
| **Temporal Server** | Docker container | `temporal:7233`    | `TEMPORAL_ADDRESS=temporal:7233`                                       |
| **HashiCorp Vault** | Host machine     | `localhost:8200`   | `VAULT_ADDR=http://127.0.0.1:8200`, token: `devorbyx-vault-root-token` |
| **HashiCorp Vault** | Docker container | `vault:8200`       | `VAULT_ADDR=http://vault:8200`, token: `devorbyx-vault-root-token`     |
| **LiteLLM Proxy**   | Host machine     | `localhost:4000`   | `LITELLM_PROXY_URL=http://localhost:4000`                              |
| **LiteLLM Proxy**   | Docker container | `litellm:4000`     | `LITELLM_PROXY_URL=http://litellm:4000`                                |

## Quickstart & Verification

```bash
# Bring up local infrastructure (Postgres, Redis, Temporal, Vault, LiteLLM)
docker compose -f infra/docker-compose.yml up -d

# Verify PostgreSQL and pgvector extension
bun run db:verify

# Verify Redis connection
bun run redis:verify

# Verify Temporal server & TypeScript worker
bun run temporal:verify

# Verify HashiCorp Vault & seed environments (dev, staging, prod, byok)
bun run vault:verify
bun run vault:seed

# Verify LiteLLM Proxy multi-model routing
bun run litellm:verify
```
