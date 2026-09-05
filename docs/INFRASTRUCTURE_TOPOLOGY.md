# DevOrbyx — Production Infrastructure Topology & Architecture (Task 134)

## 1. Production Architecture Overview

DevOrbyx is deployed as a resilient, microservice-based multi-tier architecture spanning managed edge hosting, persistent container runtime, workflow engine, and secure data layers.

```mermaid
flowchart TD
    subgraph Edge & Client Layer
        WebClient["Browser Client / Next.js SPA"]
        WebhookClient["GitHub Webhook Ingress"]
    end

    subgraph Hosting & Compute Services
        VercelWeb["Next.js Web Frontend & API (Vercel / Edge)"]
        FlySSERelay["SSE Relay Service (Fly.io / Persistent Node)"]
        TemporalWorker["Temporal Worker (Container on Fly.io / Kubernetes)"]
        FastAPIWorker["FastAPI Agent Engine (Fly.io / Docker)"]
    end

    subgraph Data & Storage Layer
        PgBouncer["PgBouncer Connection Pooler (:6432)"]
        Postgres["PostgreSQL 16 with pgvector (:5432)"]
        Redis["Redis 7 (Pub/Sub & Caching)"]
        Vault["HashiCorp Vault / Doppler (Secrets KV-v2)"]
    end

    subgraph Governance & LLM Egress
        LiteLLM["LiteLLM Proxy & Guardrails (:4000)"]
        UpstreamLLM["Anthropic / OpenAI / Google Gemini"]
    end

    WebClient -->|HTTPS / TLS| VercelWeb
    WebClient -->|SSE Stream :4001| FlySSERelay
    WebhookClient -->|POST /api/github/webhooks| VercelWeb

    VercelWeb -->|Database Queries| PgBouncer
    FastAPIWorker -->|Database Queries| PgBouncer
    PgBouncer -->|Transaction Mode| Postgres

    FlySSERelay -->|PSUBSCRIBE run:*:events| Redis
    FastAPIWorker -->|PUBLISH run:*:events| Redis

    FastAPIWorker -->|Workflow Activities| TemporalWorker
    FastAPIWorker -->|Egress LLM Requests| LiteLLM
    LiteLLM -->|Auth / Redaction / Budget Check| UpstreamLLM

    VercelWeb -->|BYOK Vault Resolution| Vault
    FastAPIWorker -->|Credentials| Vault
```

---

## 2. Four Core Services Deployment Topology

| Service                  | Technology                      | Target Hosting                          | Scalability / Process Model                                            | Ingress / Protocol                          |
| :----------------------- | :------------------------------ | :-------------------------------------- | :--------------------------------------------------------------------- | :------------------------------------------ |
| **1. Web & Dashboard**   | Next.js 15 App Router           | **Vercel** / Edge Nodes                 | Serverless / Autoscale                                                 | HTTPS (`devorbit.com`), TLS 1.3             |
| **2. SSE Relay**         | Bun / Node.js Microservice      | **Fly.io** (`fly.sse-relay.toml`)       | Persistent 24/7 process (`min_machines_running = 1`, no scale-to-zero) | HTTPS / WSS / SSE (`iad` region, Port 4001) |
| **3. Temporal Worker**   | Python 3.12 / Temporalio SDK    | **Fly.io / GHCR** (`Dockerfile.worker`) | Scalable background workers on queue `devorbyx-ingestion-queue`        | gRPC TLS (:7233)                            |
| **4. FastAPI Agent API** | FastAPI / Python 3.12 / Uvicorn | **Fly.io / Railway**                    | Persistent container runtime                                           | HTTPS (:8000), internal service mesh        |

---

## 3. Database Production Readiness & High Availability

1. **Connection Pooling (PgBouncer):**
   - Direct connection to PostgreSQL (`:5432`) is strictly reserved for migrations and advisory locking (`bun run db:migrate`).
   - All runtime application pools (Next.js serverless functions, FastAPI connection pools) connect via **PgBouncer** (`:6432`) in `transaction` pool mode with `MAX_CLIENT_CONN=1000` and `DEFAULT_POOL_SIZE=20`.
2. **Point-In-Time Recovery (PITR) & Backups:**
   - Automated physical WAL streaming provides RPO < 5 minutes.
   - Logical daily database snapshots are generated at 02:00 UTC via `infra/scripts/backup-db.sh` with 30-day rolling retention and SHA-256 checksum verification.
3. **pgvector Extension:**
   - Pre-initialized in `init.sql` and verified via `infra/scripts/verify-postgres.sh`.
   - Embeddings table indexed with HNSW indexes for sub-100ms vector similarity lookups.

---

## 4. Secrets Management & Environment Isolation

- **Zero-Secret Codebase:** Code and config contain no plaintext secrets.
- **Environment Hierarchy:**
  - `development`: Local Vault instance (`http://127.0.0.1:8200`) with root token `devorbyx-vault-root-token`.
  - `staging`: Doppler project `devorbyx-staging` / Vault mount `devorbyx/staging`.
  - `production`: Doppler project `devorbyx-prod` / Vault mount `devorbyx/prod`.
- **GitHub Actions Secret Scope:**
  - CI workflow runs on GitHub ephemeral runners with no production credentials.
  - CD deployment workflow (`.github/workflows/deploy.yml`) is bound strictly to the `production` environment with gated approvals.
