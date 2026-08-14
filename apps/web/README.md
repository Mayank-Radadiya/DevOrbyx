# @devorbyx/web — Next.js UI

**Presentation layer only.** Owns no backend logic and never touches the
database directly. All backend behavior flows `web → api (Bun) → database`
and agent work flows `api → agent (FastAPI)`.

- `src/app/` — App Router routes (dashboards, project mgmt, approval UI)
- Auth/RBAC _checks_ may live here, but data and orchestration go through `api`
- Webhook receiving may stay in web (validate + fast-enqueue), with actual
  processing owned by `api` — keep the webhook return under 100ms

API response types come from `packages/contracts`.

Run: `bun run dev:web` (from repo root) or `bun dev` (from here).
