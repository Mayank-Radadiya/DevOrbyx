# DevOrbyx — Monorepo Architecture & Workspace Specification (Task 8)

## 1. Understanding Summary

- **Purpose**: Establish a robust multi-runtime Turborepo workspace topology for DevOrbyx, supporting Next.js (web frontend), FastAPI (agent/API worker), Node/Bun microservices (SSE relay), shared TypeScript types, and local containerized infrastructure.
- **Audience**: All developers collaborating on or onboarding to DevOrbyx.
- **Core Problem Solved**: Eliminates runtime/dependency hoisting collisions between Node and Python, avoids port collisions during concurrent startup, enables shared typing, and gives a predictable single-command development experience.

---

## 2. Assumptions & Constraints

- **Package Manager & Orchestration**: Bun workspaces (`packageManager: bun@1.2.21`) + Turborepo (`turbo`).
- **Python Management**: Python 3.12+ managed via `uv` with `.venv` isolated within `apps/api`.
- **Port Allocation**:
  - `apps/web`: Port `3000` (Next.js)
  - `apps/api`: Port `8000` (FastAPI / Uvicorn)
  - `services/sse-relay`: Port `4001` (Node / Bun SSE server)
- **Security**: Real secrets and `.env.local` files are strictly excluded from git. Every app and service supplies a complete `.env.example` with placeholders for Postgres, Redis, Temporal, and Doppler/Vault keys.

---

## 3. Decision Log

| Decision                 | Chosen Approach                                                                       | Alternatives Considered                                   | Rationale                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Workspace Topology**   | Move FastAPI to `apps/api`, create `services/sse-relay`, keep `packages/shared-types` | Keep Bun server at `apps/api` and FastAPI at `apps/agent` | Adheres strictly to Task 8 requirements and clean microservice boundaries.                                    |
| **Python Isolation**     | Proxy `apps/api` dev commands to `uv run uvicorn` via `package.json`                  | Run Python via global environment or Docker-only          | Allows Turborepo to orchestrate Python services without Node hoisting issues or Docker overhead in local dev. |
| **Port Scheme**          | Web: 3000, API: 8000, SSE: 4001                                                       | 3000 / 5000 / 5001                                        | Eliminates port collisions and adheres to standard FastAPI and Next.js defaults.                              |
| **Shared Types Package** | `@devorbyx/shared-types` in `packages/shared-types`                                   | Inlining types in `apps/web`                              | Provides single source of truth for cross-service TypeScript interfaces.                                      |

---

## 4. Final Architecture & File Topology

```
devorbyx/
├── apps/
│   ├── web/                     # Next.js 16 (App Router) on port 3000
│   │   ├── package.json         # @devorbyx/web (depends on @devorbyx/shared-types)
│   │   └── .env.example         # Web environment template
│   └── api/                     # FastAPI backend on port 8000
│       ├── app/                 # FastAPI routes (e.g. /health), dependencies
│       ├── pyproject.toml       # Python package spec & uv dependencies
│       ├── package.json         # @devorbyx/api (proxying dev/sync to uv)
│       └── .env.example         # API environment template
├── services/
│   └── sse-relay/               # Node/Bun real-time SSE relay on port 4001
│       ├── src/
│       │   └── index.ts         # Health probe & server shell
│       ├── package.json         # @devorbyx/sse-relay
│       └── .env.example         # SSE relay environment template
├── packages/
│   ├── shared-types/            # Shared TypeScript interfaces & types
│   │   ├── src/
│   │   │   └── index.ts         # Exported interfaces (RunStatus, UserRole, etc.)
│   │   ├── package.json         # @devorbyx/shared-types
│   │   └── tsconfig.json        # TypeScript configuration
│   ├── configs/                 # Shared base configs (tsconfig, etc.)
│   ├── contracts/               # OpenAPI / contract specifications
│   └── db/                      # Database schema & client package
├── infra/                       # Docker Compose, scripts, DB/Temporal init
│   ├── docker-compose.yml       # Postgres (pgvector), Redis, Temporal, Vault
│   ├── init.sql                 # Initial DB scripts
│   └── scripts/                 # Verification & setup scripts
├── package.json                 # Root workspace orchestrator (apps/*, services/*, packages/*)
├── turbo.json                   # Pipeline task definitions (dev, build, typecheck, clean)
├── .gitignore                   # Ignore rules for secrets, virtualenvs, build outputs
└── README.md                    # Step-by-step developer onboarding guide
```

---

## 5. Startup & Verification Commands

```bash
# 1. Install dependencies
bun install
(cd apps/api && uv sync)

# 2. Start infra services
bun run infra:up

# 3. Copy environment files
cp apps/web/.env.example apps/web/.env.local
cp apps/api/.env.example apps/api/.env.local
cp services/sse-relay/.env.example services/sse-relay/.env.local

# 4. Start all services concurrently
bun run dev
```
