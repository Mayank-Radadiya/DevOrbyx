# DevOrbyx

> Governance and trust layer for AI coding agents.

DevOrbyx provides role-gated access, real-time observability, blast-radius constraints, and budget caps around AI agents executing code changes.

---

## 🏛️ Monorepo Architecture

The repository is organized as a Turborepo monorepo using Bun workspaces with isolated Python environments:

```
devorbyx/
├── apps/
│   ├── web/                     # Next.js 16 App Router (Port 3000)
│   └── api/                     # FastAPI backend & Agent worker (Port 8000)
├── services/
│   └── sse-relay/               # Node/Bun real-time SSE relay (Port 4001)
├── packages/
│   ├── shared-types/            # Shared TypeScript type definitions
│   ├── configs/                 # Shared base tsconfig & tool configs
│   ├── contracts/               # OpenAPI specs & contract schemas
│   └── db/                      # Database schema & client package
├── infra/                       # Docker Compose & verification scripts
│   ├── docker-compose.yml       # Postgres 16 (pgvector), Redis, Temporal, Vault, LiteLLM
│   ├── litellm_config.yaml      # LiteLLM model routing definitions (Anthropic, Gemini, OpenAI)
│   ├── init.sql                 # Database initialization script
│   └── scripts/                 # Health check & secret setup scripts
└── docs/                        # Architectural documentation & specifications
```

### Services & Port Allocation

| Service / App     | Location             | Runtime                | Default Port         | Role                                              |
| ----------------- | -------------------- | ---------------------- | -------------------- | ------------------------------------------------- |
| **Web**           | `apps/web`           | Next.js 16 / React 19  | `3000`               | Frontend dashboard & UI                           |
| **LiteLLM Proxy** | `infra/` (Docker)    | LiteLLM Proxy          | `4000`               | Multi-model LLM routing gateway & governance      |
| **SSE Relay**     | `services/sse-relay` | Bun / Node             | `4001`               | Real-time event streaming & notifications         |
| **API**           | `apps/api`           | FastAPI / Python 3.12+ | `8000`               | Primary backend, Project Brain, RAG & agent loops |
| **PostgreSQL**    | `infra/` (Docker)    | Postgres 16 + pgvector | `5432`               | Primary database                                  |
| **Redis**         | `infra/` (Docker)    | Redis 7                | `6379`               | Caching & event pub/sub                           |
| **Temporal**      | `infra/` (Docker)    | Temporal Server        | `7233` (Web: `8233`) | Workflow orchestration                            |
| **Vault**         | `infra/` (Docker)    | HashiCorp Vault        | `8200`               | Local secrets management                          |

---

## 🚀 Getting Started

### 1. Prerequisites

Ensure you have the following installed on your machine:

- **[Bun](https://bun.sh/)** (`>= 1.2.0`)
- **[uv](https://docs.astral.sh/uv/)** (`>= 0.4.0`) for Python management
- **[Docker Desktop](https://www.docker.com/)** or Docker Engine (`>= 24.0`)

---

### 2. Installation

Clone the repository and install all Node/Bun and Python dependencies:

```bash
# Clone the repository
git clone https://github.com/Mayank-Radadiya/DevOrbit.git devorbyx
cd devorbyx

# Install JS/TS workspace dependencies (Turborepo, Next.js, etc.)
bun install

# Sync Python dependencies for FastAPI backend
(cd apps/api && uv sync)
```

---

### 3. Environment Configuration

Copy the provided `.env.example` templates to `.env.local` in each application and service:

```bash
# Apps
cp apps/web/.env.example apps/web/.env.local
cp apps/api/.env.example apps/api/.env.local

# Services
cp services/sse-relay/.env.example services/sse-relay/.env.local
```

> **Note**: For secrets management with Doppler or HashiCorp Vault, refer to [`docs/SECRETS_MANAGEMENT.md`](docs/SECRETS_MANAGEMENT.md).

---

### 4. Start Local Infrastructure

Boot the containerized services (Postgres with pgvector, Redis, Temporal, Vault, LiteLLM):

```bash
bun run infra:up
```

Verify infrastructure connectivity:

```bash
bun run db:verify        # Checks Postgres connection & pgvector extension
bun run redis:verify     # Checks Redis ping
bun run temporal:verify  # Checks Temporal workflow server
bun run vault:verify     # Checks HashiCorp Vault status
bun run litellm:verify   # Checks LiteLLM proxy health & multi-provider model routing
```

#### Testing LiteLLM Multi-Model Routing

You can test provider routing directly via standard OpenAI-compatible requests:

```bash
# Anthropic Claude 3.5 Sonnet
curl -X POST http://localhost:4000/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "claude-3-5-sonnet-20240620",
    "messages": [{"role": "user", "content": "Hello Claude!"}]
  }'

# Google Gemini 1.5 Pro
curl -X POST http://localhost:4000/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gemini-1.5-pro",
    "messages": [{"role": "user", "content": "Hello Gemini!"}]
  }'
```

---

### 5. Start Development Stack

Start all applications and services simultaneously using Turborepo:

```bash
bun run dev
```

This starts:

- **Next.js Web**: [http://localhost:3000](http://localhost:3000)
- **FastAPI Backend**: [http://localhost:8000](http://localhost:8000) (Health: [http://localhost:8000/health](http://localhost:8000/health))
- **SSE Relay**: [http://localhost:4001](http://localhost:4001) (Health: [http://localhost:4001/health](http://localhost:4001/health))

---

## 🛠️ Individual Service Commands

You can run and test individual services independently:

```bash
# Run single service via Turbo filter
bun run dev:web   # Next.js web only
bun run dev:api   # FastAPI backend only
bun run dev:sse   # SSE relay only

# Type checking across all packages
bun run typecheck

# Build all packages
bun run build

# Run FastAPI backend tests
(cd apps/api && uv run pytest)

# Tear down infrastructure
bun run infra:down
```

---

## 🔒 Security & Secrets

- Real credentials and `.env.local` files are strictly excluded from version control.
- Never commit API keys or private certificates to git.
- For Doppler setup and Vault seeding, use `bun run doppler:setup` and `bun run vault:seed`.
