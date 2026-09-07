# Epic 3 Audit & Completion (Tasks 34–42)

Fixed point: `99fdf48` → HEAD `6cd4700` (5 commits, this session).
Spec: `task/Task.md` lines 86–104. Standards: Task 33 (Drizzle canonical), 70 (Zod 400), 71 (useActionState), 2 (shadcn).

## Verdict per task

- [x] **T34 GitHub OAuth + profile sync + /sign-in guard** — PASS (as Better Auth substitute for Clerk/NextAuth). `lib/auth.ts` GitHub provider, `mapProfileToUser` syncs githubId/username/avatar, idempotent on repeat login. Guard proven: `dashboard/layout.tsx:12-18` + `dashboard/[slug]/settings/page.tsx:50-52` redirect unauth to `/sign-in?callbackUrl=`. Auth suites: 26 + 36 pass.
- [x] **T35 session middleware, 401 + test route** — PASS. `requireUser`/`withAuth` (`lib/auth-utils.ts:180-233`) 401 fail-closed; `withRole` delegates auth first. Covered by `api-middlewares.test.ts` + `auth-api.test.ts` (67 pass with RBAC). Comment fixed: role resolution is Redis-cached, not live DB (`6c41df9`).
- [x] **T36 checkPermission + matrix** — PASS after fix. Hierarchy existed; per-action matrix was missing. Added `ROLE_ACTIONS` + `canPerformAction` (`f35c8ad`): approve/dispatch/configure→maintainer, propose→contributor, read→viewer, Owner inherits all. 39 RBAC tests pass.
- [x] **T37 withRole 403/200** — PASS. `lib/api-middlewares.ts:151-208` auth→org resolve→role check→handler, fail-closed both stages. Proven by middleware + test-rbac + members suites.
- [x] **T38 org/member APIs, atomic Owner, role-gated** — PASS after fix. POST /api/orgs transaction (org + owner membership + orgUsage + legal stamp), GET scoped to member, members POST/PATCH/DELETE maintainer-gated with escalation (maintainer-cannot-grant-owner), last-owner + self-demote guards, cache invalidation. Canonical `orgRoleZodSchema` now end-to-end (`aa87397`); removed 3 local ORG_ROLES copies. 75 org/member/notification API tests pass.
- [x] **T39 CreateOrg UI + zero-org landing** — PASS with documented supersession. `/dashboard/new` + `CreateOrgForm` (Zod `createOrgSchema`, 409 slug conflict inline) works; zero-org redirect goes to `/onboarding` wizard Step 1 (Task 170 superset of `/dashboard/new`), not bare `/dashboard/new` — noted in code (`10ae10d`). Form stays react-hook-form+fetch: spec silent on technique here, and Task 71 `useActionState` migration is a separate UI-wide concern, not a fidelity miss.
- [x] **T40 settings/members UI, Owner/Maintainer only** — PASS. `/dashboard/[slug]/settings` server-gated (`hasRequiredRole(role,"maintainer")`, others bounced), members+roles+invite+role/remove via shadcn Card/Badge/Dialog. 54 settings/creation/notification UI tests pass.
- [x] **T41 notification service** — PASS after fix. `createNotification` writes notifications table, Zod-validated, debounce/dedupe, user-scoped reads, IDOR-safe PATCH. Added Task-spec positional overload `createNotification(userId,type,title,body,link,relatedRunId)` mapping body→message, link→actionUrl (`6cd4700`); canonical object form unchanged. Reused `isValidUuid`, removed 2 local UUID_REGEX copies.
- [x] **T42 bell UI** — PASS. Bell + unread badge, dropdown title/time/link, mark-all-read persists, click marks read + safe-navigate (external blocked), 30s polling (spec allows polls-or-subscribes; SSE push noted as future `ponytail` comment in code).

## What was deliberately NOT changed

- Better Auth kept over Clerk/NextAuth (functional substitute, profile sync + guards proven).
- Redis 5-min membership cache kept (invalidated on all mutations; comment corrected).
- react-hook-form kept on CreateOrgForm (no spec requirement; useActionState migration deferred as UI-wide Task 71 follow-up).
- Native `<select>` in members-table + motion button on sign-in kept (shadcn swap is cosmetic, no behavior gap; flagged for later).
- Multi-alias invite/mark-read schemas kept (backward-compat; canonical inviteMemberSchema exists alongside).

## Prove-it evidence (bun test, apps/web)

- RBAC core: 39 pass (`rbac`, `rbac-permissions`, `rbac-cache`)
- Auth/middleware: 67 pass (`api-middlewares`, `auth-api`, + rbac re-run)
- Orgs/members/notifications API: 75 pass (`notifications`, `orgs-api`, `member-role-management-api`, `org-invites-api`, `notification-center-integration`)
- UI: 54 pass (`org-settings-ui`, `notification-ui`, `org-creation-ui`)
- Typecheck: only pre-existing `webhook-push.test.ts(335,10)` implicit-any, untouched.

## Commits (this session)

1. `f35c8ad` feat(rbac): Task 36 per-action matrix
2. `aa87397` refactor(orgs): canonical orgRoleZodSchema (Task 38)
3. `6c41df9` docs(rbac): withRole cache comment (Tasks 35/37)
4. `10ae10d` docs(dashboard): onboarding supersession note (Task 39)
5. `6cd4700` feat(notifications): isValidUuid + positional overload (Task 41)
