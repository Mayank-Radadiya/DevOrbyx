# Rules for every agent in this repo

If you are a Codex worker: you have one task. Complete it, prove it works, report, stop.
If you are the Orca coordinator: also follow `docs/agent/ORCA_PROMPT.md`, which lets you commit `docs/agent/` and merge reviewed PRs into `v2.0.0`.

## This machine

8 GB RAM, shared by all agents.

- Never run a production build, the full test suite or end-to-end tests here. GitHub Actions runs them.
- **Never run Docker, Temporal, or a local database on this Mac.**
- Run checks through `scripts/agent/light.sh <command>`. It queues them so only one runs at a time.
- Test and lint only the files you changed. Type-check the project once, just before opening a PR.
- Start a dev server only if the task needs one. One on the whole machine, stopped when done. Do not wrap it in `light.sh`.
- No watch mode. Never start other agents or subagents.

## Project commands

Stack: Turborepo monorepo (`bun@1.4.0`, `bun.lock`) with Next.js 16 / React 19 / Tailwind v4 (`apps/web`), FastAPI / Python 3.12 / `uv` (`apps/api`, `apps/workers`), Drizzle ORM / Postgres + pgvector (`packages/db`), Mintlify (`apps/docs`), Bun SSE relay (`services/sse-relay`), and CLI (`packages/cli`).

- Package manager: `bun` (`bun@1.4.0`, `bun.lock`) for JS/TS; `uv` (Python 3.12, `apps/api/uv.lock`) for `apps/api` and `apps/workers`
- Lint one file: `scripts/agent/light.sh bunx eslint <path>` (TS/JS); `scripts/agent/light.sh uv run --project apps/api ruff check <path>` (Python)
- Type-check: `scripts/agent/light.sh bun run --filter=@devorbyx/web typecheck` (or `scripts/agent/light.sh bun run typecheck` for workspace; Python has no mypy/pyright configured)
- Test one file: `scripts/agent/light.sh bun test --isolate <path>` (in `apps/web`), `scripts/agent/light.sh bun test <path>` (other JS/TS packages), or `scripts/agent/light.sh uv run --project apps/api pytest <path>` (Python)
- Dev server: `bun run dev:web` (port 3000), `bun run dev:api` (port 8000), `bun run dev:sse`

## Git

- Branch from the latest `origin/v2.0.0` as `fix/`, `feat/`, `ui/` or `chore/` plus the task ID.
- Conventional Commits, small commits, push after each working step.
- PRs target `v2.0.0`. Never target, push to or merge into `main`.
- Never force-push, rebase pushed commits or use `--no-verify`. Never merge your own PR.
- Stay inside your task. Report other problems instead of fixing them.
- Workers do not edit `docs/agent/`.

## Code

- Follow the existing structure and conventions. Move files only when the task says so.
- TypeScript stays strict. No `any`, no `@ts-ignore`.
- One responsibility per file. Consider splitting a file that passes about 300 lines.
- Names say what things do. No dead code, commented-out code or stray logs.
- Comments explain why. Add a short doc comment to exported functions, components and API handlers.
- Check the installed version of a library before using its API.
- Add a dependency only when nothing already present does the job, and say why.

## Python rules

- Python 3.12+, managed via `uv` (`apps/api/pyproject.toml` and `apps/api/uv.lock`). Never edit the lockfile by hand.
- Add type hints to all new and edited functions; validate external inputs with Pydantic models at the boundary.
- Pass `uv run --project apps/api ruff check <path>` and `ruff format --check <path>` on changed files.
- Never use bare `except:`, `eval`, `exec`, `shell=True`, or string-interpolated SQL.
- Never execute untrusted user/repo code directly on the host server; if a sandbox provider is disabled, fail closed and refuse to run.
- Keep async handlers non-blocking; log detailed exceptions server-side and return safe messages to clients.
- Use `pytest` (unit tests with mocks/fakes — never require Docker, Temporal, or a live database locally).

## Backend

- Validate every external input with a schema at the boundary.
- Check authentication **and** ownership in every server action and route. Never trust an ID from the client.
- Parameterised queries or the ORM only.
- Secrets live in server-side environment variables. Keep `.env.example` current.
- Rate limit auth, AI and other costly endpoints. Verify webhook signatures.
- Log error details on the server; return safe messages to the client.
- Paginate lists, index queried columns, avoid N+1 queries.
- Migrations only add and must be idempotent (safe to run twice). Destructive ones need the owner's approval.
- Never run Vault scripts or database migrations against real systems.

## Frontend

Read `docs/DESIGN.md` and use `$ui-quality`. Keep client JavaScript small and lazy-load heavy parts.

## Proof

- For a bug or security fix, reproduce it with a failing test first, then fix it.
- Never delete, skip or weaken a test to get a pass.
- If you could not run or verify something, say so plainly.

## Report

End with: what changed, files touched, commands run and their results, evidence for each acceptance criterion, what is unverified, follow-ups.

## Existing repo conventions

### Issue tracker

Issues live as markdown files under `.scratch/<feature>/` in this repo. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical roles with default label strings (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `CONTEXT.md` + `docs/adr/`. See `docs/agents/domain.md`.
