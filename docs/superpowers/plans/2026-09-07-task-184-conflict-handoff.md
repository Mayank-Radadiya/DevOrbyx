# Task 184 — Rebase Conflict Detection and Handoff Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When auto-rebase hits a merge conflict (409/422), pause the run as `paused_conflict_handoff`, notify maintainers with conflicting files + dashboard link, show a dashboard alert with file list + git CLI instructions + Cancel Run, and allow mark-resolved to resume.

**Architecture:** New `run_status` enum value flows through Drizzle schema → migration → shared-types → status-meta → UI. Python side adds a `mark_conflict_handoff` activity (direct asyncpg run-row update + notification INSERTs, mirroring `webhook_activities.py`) chained from `RebaseWorkflow` on conflict results. Conflicting files ride in `runs.rejection_reason` as `CONFLICT_FILES::<json>::<msg>` so no new column is needed and the UI parses it. Resolve is a new TS route mirroring `resume-budget`.

**Tech Stack:** Drizzle ORM (pgEnum + SQL migration), Python Temporal (activities/workflows, asyncpg, httpx), Next.js App Router API routes, React (run-review-view alert).

**Spec:** No reachable spec file (issue-tracker brief lost); requirements reconstructed from prior exploration context. All rulings below are provisional against that reconstruction.

## Global Constraints

- No new DB column for conflicting files: encode in `runs.rejection_reason` as `CONFLICT_FILES::<json-array>::<human-message>`.
- `paused_conflict_handoff` stays non-terminal and cancellable: do NOT add it to cancel `TERMINAL_STATUSES`.
- Out of scope: AI auto-resolve, browser-based conflict editor.
- update-branch API returns no file list: fetch `GET /repos/{full}/pulls/{n}/files`, fallback to `[]` on any failure.
- Python cannot reach TS `createNotification`: use direct asyncpg `INSERT INTO notifications` per `webhook_activities.py:428-442`, type `warning`.
- Follow existing patterns verbatim: migration `0067_repo_ingestion_status_values.sql` (`ALTER TYPE ... ADD VALUE IF NOT EXISTS`), `resume-budget/route.ts` for resolve endpoint, `run-review-view.tsx:521-537` budget alert for conflict alert.

---

### Task 1: DB enum value + shared types + status meta

**Files:**

- Modify: `packages/db/src/schema.ts:491-513` (add `"paused_conflict_handoff"` to `runStatusEnum` after `"paused_rogue_agent_rollback"`)
- Create: `packages/db/src/migrations/0073_run_status_conflict_handoff.sql`
- Modify: `packages/shared-types/src/index.ts:24-45` (add `| "paused_conflict_handoff"` after `"paused_rogue_agent_rollback"`)
- Modify: `apps/web/src/lib/runs/status-meta.ts:8-29,38-67` (extend `RunStatus` union + `STATUS_META` entry `{ label: "Paused — merge conflict", variant: "secondary" }`)
- Modify: `packages/db/tests/db.test.ts:290` (extend expected enum-values array)
- Regenerate: `packages/db/src/migrations/meta/` snapshot via drizzle-kit generate (check `packages/db/package.json` scripts first)

**Interfaces:**

- Consumes: nothing (first task).
- Produces: `paused_conflict_handoff` valid everywhere `RunStatus` is referenced; migration `0073` applies cleanly. Later tasks rely on the literal string `paused_conflict_handoff` and the `CONFLICT_FILES::<json>::<msg>` encoding documented here.

- [ ] **Step 1: Extend the failing surface — add status to db.test.ts expected values**

```ts
// packages/db/tests/db.test.ts — add to the enum values array:
//   "paused_conflict_handoff",
```

Run: `npx vitest run tests/db.test.ts` in `packages/db`
Expected: FAIL (enum value missing from schema)

- [ ] **Step 2: Add enum value to schema.ts**

```ts
export const runStatusEnum = pgEnum("run_status", [
  // ... existing ...
  "paused_rogue_agent_rollback",
  "paused_conflict_handoff",
  // ... rest ...
]);
```

- [ ] **Step 3: Create migration 0073**

```sql
-- packages/db/src/migrations/0073_run_status_conflict_handoff.sql
ALTER TYPE "public"."run_status" ADD VALUE IF NOT EXISTS 'paused_conflict_handoff';
```

- [ ] **Step 4: Regenerate drizzle snapshot meta**

Run the generate script from `packages/db/package.json` (e.g. `npm run db:generate` or `npx drizzle-kit generate`). Verify `meta/0073*` snapshot exists and contains `paused_conflict_handoff`. If the repo pattern is hand-maintained snapshots, copy the `0072` snapshot approach instead — check how `0067` did it first.

- [ ] **Step 5: Update shared-types + status-meta**

```ts
// packages/shared-types/src/index.ts
  | "paused_rogue_agent_rollback"
  | "paused_conflict_handoff"
```

```ts
// apps/web/src/lib/runs/status-meta.ts — union + meta:
  | "paused_rogue_agent_rollback"
  | "paused_conflict_handoff"
// ...
  paused_conflict_handoff: { label: "Paused — merge conflict", variant: "secondary" },
```

Also update the `21` count in the status-meta doc comment to `22` and the schema.ts `21-state` comment to `22-state`.

- [ ] **Step 6: Run tests**

Run: `npx vitest run tests/db.test.ts` in `packages/db`; `npx tsc --noEmit` in `packages/shared-types` and `apps/web`
Expected: PASS, no type errors

- [ ] **Step 7: Commit**

```bash
git add packages/db/src/schema.ts packages/db/src/migrations/0073_run_status_conflict_handoff.sql packages/db/src/migrations/meta packages/shared-types/src/index.ts apps/web/src/lib/runs/status-meta.ts packages/db/tests/db.test.ts
git commit -m "feat(db): add paused_conflict_handoff run status (Task 184)"
```

---

### Task 2: Python handoff activity + workflow chaining

**Files:**

- Modify: `apps/api/app/activities/rebase.py` (add `mark_conflict_handoff` activity; enrich conflict return with `http_status`)
- Modify: `apps/api/app/workflows/rebase_workflow.py` (chain handoff activity on conflict; forward run_id/org_id/repo_id)
- Modify: `apps/api/app/workers/ingestion_worker.py` (register new activity in `ALL_INGESTION_ACTIVITIES`)
- Modify: `apps/api/tests/test_rebase_workflow.py` (new tests)

**Interfaces:**

- Consumes: `paused_conflict_handoff` status value (Task 1); `CONFLICT_FILES::<json>::<msg>` encoding (defined here, parsed by Task 4).
- Produces: `mark_conflict_handoff(payload) -> {"status": "handoff_created", ...}`; conflict path of `RebaseWorkflow` ends with run row paused + notifications sent.

Payload contract for `mark_conflict_handoff` (built by workflow from `RebaseWorkflowInput` + conflict result):

```python
{
    "run_id": str, "org_id": str, "repo_id": str,
    "repo_full_name": str, "branch_name": str, "pr_number": int,
    "installation_id": int | None, "http_status": int,
}
```

Encoding written to `runs.rejection_reason`:

```
CONFLICT_FILES::["src/a.ts","src/b.ts"]::Auto-rebase of branch <b> (PR #<n>) hit a merge conflict (HTTP <s>). Resolve locally, then mark resolved.
```

Notification row: `type='warning'`, `title='Rebase conflict needs you'`, `message` includes branch, PR number, file count + first 5 files, `action_url` = run-detail dashboard link (grep the codebase for an existing run-detail `action_url`/link pattern and reuse it exactly; if none exists, use `f"/dashboard/orgs/{org_id}/repos/{repo_id}/runs/{run_id}"`).

- [ ] **Step 1: Write failing test — handoff pauses run and notifies**

```python
@pytest.mark.asyncio
async def test_mark_conflict_handoff_pauses_run_and_notifies():
    """Conflict handoff sets paused_conflict_handoff, stores files, notifies maintainers."""
    # Fake asyncpg conn: fetch (pr/files via httpx fake), fetchrow (run), execute (update+inserts),
    # fetch (org_memberships -> 2 members). Assert:
    # - UPDATE runs SET status='paused_conflict_handoff' executed with CONFLICT_FILES:: prefix
    # - 2 notification INSERTs with type 'warning' and dashboard action_url containing run_id
```

Follow the existing `FakeHttpClient`/`_client_cls` pattern in the test file for the `GET pulls/11/files` call returning `[{"filename": "src/a.ts"}, {"filename": "src/b.ts"}]`. For asyncpg, fake a minimal conn object with `fetchrow/fetch/execute` recording calls (check how other activity tests in `apps/api/tests/` fake the pool; reuse that helper if one exists).

Run: `pytest apps/api/tests/test_rebase_workflow.py::test_mark_conflict_handoff_pauses_run_and_notifies -v`
Expected: FAIL with "mark_conflict_handoff not defined" (import it from `app.activities.rebase`)

- [ ] **Step 2: Write failing test — files fetch falls back to []**

```python
@pytest.mark.asyncio
async def test_mark_conflict_handoff_empty_files_on_fetch_failure():
    """pr/files 404 -> files [] still pauses run and notifies (no file names in message)."""
```

Run it, expect same import FAIL.

- [ ] **Step 3: Write failing test — workflow chains handoff on conflict**

```python
@pytest.mark.asyncio
async def test_rebase_workflow_chains_handoff_on_conflict():
    """Mock update_branch -> conflict; mock mark_conflict_handoff records payload incl. run_id/org_id/repo_id."""
```

Use the `WorkflowEnvironment.start_time_skipping` + `Worker` pattern from `test_rebase_workflow_accepts_dict_input`, registering both a mock `update_branch_activity` (returns conflict) and a mock handoff activity. Assert handoff payload carries `run_id`, `org_id`, `repo_id`, `pr_number`.

Run, expect FAIL.

- [ ] **Step 4: Implement `mark_conflict_handoff` in rebase.py**

```python
CONFLICT_PREFIX = "CONFLICT_FILES::"

def _encode_conflict_files(files: list[str], branch: str, pr_number: int, http_status: int) -> str:
    import json
    msg = (
        f"Auto-rebase of branch {branch} (PR #{pr_number}) hit a merge conflict "
        f"(HTTP {http_status}). Resolve locally, then mark resolved."
    )
    return f"{CONFLICT_PREFIX}{json.dumps(files)}::{msg}"

def _decode_conflict_files(reason: str | None) -> list[str]:
    import json
    if not reason or not reason.startswith(CONFLICT_PREFIX):
        return []
    try:
        return json.loads(reason[len(CONFLICT_PREFIX):].split("::", 1)[0])
    except Exception:
        return []
```

Activity logic:

1. Validate `run_id`, `org_id`, `repo_id`, `repo_full_name`, `pr_number` present else `{"status": "skipped", ...}`.
2. `token = await get_installation_access_token(installation_id)`; files fetch only if token: `GET {GITHUB_API_BASE}/repos/{full}/pulls/{n}/files?per_page=100`, collect `filename` strings; ANY exception/non-200 → `files = []`.
3. Get asyncpg pool (same helper `webhook_activities.py` uses — check its imports for the pool getter, e.g. `get_pool()`; reuse exactly).
4. `UPDATE runs SET status='paused_conflict_handoff', rejection_reason=<encoded>, updated_at=NOW() WHERE id=$1`.
5. Fetch `org_memberships` owners/maintainers (copy `webhook_activities.py:416-422` query), `INSERT INTO notifications` per member (copy `:428-442` shape, `type='warning'`, dashboard `action_url`).
6. Wrap notify in try/except + `logger.warning` (copy `:443-448`); handoff must succeed even if notify fails.
7. Return `{"status": "handoff_created", "run_id", "pr_number", "branch_name", "conflicting_files": files}`.

- [ ] **Step 5: Enrich conflict return + chain in workflow**

In `update_branch_activity`, conflict branch returns `{"status": "conflict", "pr_number", "branch_name", "http_status": res.status_code}` (keep old keys; existing test `test_update_branch_conflict_is_graceful_noop` must still pass — it asserts only `status`/`pr_number`).

In `rebase_workflow.py`: import `mark_conflict_handoff` alongside `update_branch_activity` in the `unsafe.imports_passed_through` block; after the activity call, `if result.get("status") == "conflict":` execute handoff activity with the payload contract above (built from `input_data` + `http_status`), `start_to_close_timeout=timedelta(seconds=60)`, same retry policy; return handoff result merged with `run_id`. Non-conflict results unchanged.

Register `mark_conflict_handoff` in `ALL_INGESTION_ACTIVITIES` in `ingestion_worker.py` (find the list, append).

- [ ] **Step 6: Run tests**

Run: `pytest apps/api/tests/test_rebase_workflow.py -v`
Expected: all PASS (old + 3 new)

- [ ] **Step 7: Commit**

```bash
git add apps/api/app/activities/rebase.py apps/api/app/workflows/rebase_workflow.py apps/api/app/workers/ingestion_worker.py apps/api/tests/test_rebase_workflow.py
git commit -m "feat(rebase): conflict handoff pauses run and notifies (Task 184)"
```

---

### Task 3: resolve-conflict endpoint + cancel stays valid

**Files:**

- Create: `apps/web/src/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/resolve-conflict/route.ts`
- Modify: `apps/web/src/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/cancel/route.ts` (no logic change expected — verify `TERMINAL_STATUSES` does NOT contain the new status; only touch if it does)
- Create: `apps/web/tests/resolve-conflict.test.ts` (mirror whatever test setup covers `resume-budget`/`cancel` routes — grep `apps/web/tests` for those first and copy the harness)

**Interfaces:**

- Consumes: `paused_conflict_handoff` (Task 1).
- Produces: `POST .../resolve-conflict` → `{ success: true }`; cancel from conflict-paused state still returns success.

- [ ] **Step 1: Write failing test — resolve-conflict resumes**

```ts
// POST resolve-conflict on a paused_conflict_handoff run -> { success: true }, status back to executing, audit log written.
// POST on an executing run -> 409.
```

Copy the harness from the existing resume-budget/cancel route test. Run: `npx vitest run tests/resolve-conflict.test.ts` in `apps/web`. Expected: FAIL (route missing).

- [ ] **Step 2: Write failing test — cancel from conflict state works**

```ts
// POST cancel on a paused_conflict_handoff run -> { success: true } (not 409 terminal).
```

Expected: FAIL or PASS depending on harness; if PASS already, keep as regression guard.

- [ ] **Step 3: Implement resolve-conflict route (copy resume-budget shape)**

Copy `resume-budget/route.ts` verbatim structure: `withRole("maintainer", ...)`, same row query, guard `row.status !== "paused_conflict_handoff"` → 409 `Run is not conflict-paused (current status: ...)`. No body schema needed (empty `{}`); skip `newCapAmount`/budget logic and the LiteLLM provisioning block (no spend resumes — delete, don't copy). Signal: `await signalRunWorkflow(runId, "resolve_conflict", user.id)` with the same `WorkflowNotFoundError` → 409 mapping. Then `UPDATE runs SET status='executing'`, audit `action: "run.conflict_resolved"`, `metadata: { resolvedBy: user.id }`, return `{ success: true }`.

- [ ] **Step 4: Verify cancel route needs no change; add status to test guard**

Confirm `TERMINAL_STATUSES` in `cancel/route.ts` lacks `paused_conflict_handoff`. No edit if so.

- [ ] **Step 5: Run tests + typecheck**

Run: `npx vitest run tests/resolve-conflict.test.ts` in `apps/web`; `npx tsc --noEmit` in `apps/web`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/resolve-conflict/route.ts apps/web/tests/resolve-conflict.test.ts
git commit -m "feat(runs): resolve-conflict resumes merge-conflict-paused runs (Task 184)"
```

---

### Task 4: Dashboard conflict alert UI

**Files:**

- Modify: `apps/web/src/components/repos/run-review-view.tsx` (conflict alert block after the budget-paused block `:521-537`)
- Modify: `apps/web/tests/` — extend the run-review-view test if one exists (grep for `resume-budget`/`budgetPaused` in tests; otherwise add `apps/web/tests/run-conflict-alert.test.tsx` following the existing component-test pattern)

**Interfaces:**

- Consumes: `CONFLICT_FILES::<json>::<msg>` encoding (Task 2), `POST resolve-conflict` + `POST cancel` endpoints (Task 3).
- Produces: visible alert with file list, CLI instructions, Cancel + Mark-resolved buttons.

Parser (co-locate at top of run-review-view.tsx or a `lib/runs/conflict-files.ts` if a lib file fits better — single small helper, keep in the component file):

```ts
function parseConflictFiles(reason: string | null | undefined): string[] {
  const PREFIX = "CONFLICT_FILES::";
  if (!reason?.startsWith(PREFIX)) return [];
  try {
    const parsed: unknown = JSON.parse(reason.slice(PREFIX.length).split("::", 1)[0]);
    return Array.isArray(parsed) ? parsed.filter((f): f is string => typeof f === "string") : [];
  } catch {
    return [];
  }
}
```

- [ ] **Step 1: Write failing component test**

```tsx
// Render with run.status="paused_conflict_handoff",
// run.rejectionReason='CONFLICT_FILES::["src/a.ts"]::msg', run.branchName="devorbyx/fix-a":
// - file name shown, "git fetch origin" + "git checkout devorbyx/fix-a" instructions shown
// - fetch-mock POST resolve-conflict on "Mark resolved" click
// - fetch-mock POST cancel on "Cancel run" click
```

Run: `npx vitest run tests/run-conflict-alert.test.tsx` in `apps/web`. Expected: FAIL.

- [ ] **Step 2: Implement alert block (copy budget-paused block shape)**

```tsx
const conflictPaused = status === "paused_conflict_handoff";
const conflictFiles = parseConflictFiles(run.rejectionReason);

const markResolved = useCallback(async () => {
  setBusy("resolve-conflict");
  try {
    const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/resolve-conflict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      toastManager.add({ title: "Mark resolved failed", description: data.error, type: "error" });
      return;
    }
    toastManager.add({ title: "Conflict marked resolved", type: "success" });
    setTimeout(() => void refresh(), 4000);
  } finally {
    setBusy(null);
  }
}, [orgId, repoId, runId, refresh]);
```

Cancel: reuse the existing cancel button/handler if the component already has one for other states (grep `cancel` in the file first); if none, add a `cancelRun` callback POSTing to the `cancel` route with the same toast+refresh shape and a destructive-outline Button.

Alert JSX directly after the `{budgetPaused && (...)}` block:

```tsx
{
  conflictPaused && (
    <Alert variant="destructive" data-testid="run-conflict-alert">
      <AlertTitle>Merge conflict — your move</AlertTitle>
      <AlertDescription className="space-y-2">
        <span>
          Auto-rebase could not merge the base into {run.branchName}. Resolve locally, then mark
          resolved.
        </span>
        {conflictFiles.length > 0 && (
          <ul className="list-disc pl-4 font-mono text-xs" data-testid="run-conflict-files">
            {conflictFiles.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        )}
        <pre className="overflow-auto whitespace-pre-wrap rounded bg-muted/50 p-2 font-mono text-[11px]">
          {`git fetch origin
git checkout ${run.branchName ?? "<ai-branch>"}
git merge origin/${baseBranch ?? "main"}  # resolve conflicts, then git push`}
        </pre>
        <div className="flex gap-2">
          {DECIDER_ROLES.has(userRole) && (
            <Button size="sm" onClick={() => void markResolved()} disabled={busy !== null}>
              {busy === "resolve-conflict" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                "Mark resolved"
              )}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => void cancelRun()}
            disabled={busy !== null}
          >
            Cancel run
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
```

For `baseBranch`: check what props/data the component already holds for the repo default branch (grep `defaultBranch` in the file); use it if present, else hardcode `main` in the template with no extra plumbing. `busy` union type: extend with `"resolve-conflict"` (find its declaration, likely `useState<string | null>` or a union — extend only if union).

- [ ] **Step 3: Run tests + typecheck**

Run: component test file + `npx tsc --noEmit` in `apps/web`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/repos/run-review-view.tsx apps/web/tests/run-conflict-alert.test.tsx
git commit -m "feat(web): conflict handoff alert with resolve + cancel (Task 184)"
```

---

### Task 5: Full verification pass

**Files:** none (verification only — no code changes; if anything fails, fix in a new Task-6 commit, never amend).

- [ ] **Step 1: Python suite**

Run: `pytest apps/api/tests/test_rebase_workflow.py -v` from `apps/api`
Expected: all PASS

- [ ] **Step 2: Web suite for touched areas**

Run: `npx vitest run tests/resolve-conflict.test.ts tests/run-conflict-alert.test.tsx tests/db.test.ts` (db test from `packages/db`)
Expected: all PASS

- [ ] **Step 3: Typecheck + lint touched packages**

Run: `npx tsc --noEmit` in `packages/db`, `packages/shared-types`, `apps/web`; Python `ruff check app/activities/rebase.py app/workflows/rebase_workflow.py` (or the repo's configured linter) in `apps/api`
Expected: clean

- [ ] **Step 4: Migration smoke**

Run: `ALTER TYPE` migration file against a scratch Postgres if available (`psql -f packages/db/src/migrations/0073_run_status_conflict_handoff.sql`); at minimum verify the file parses and the snapshot meta lists the value. Record what was run in the final report.

- [ ] **Step 5: Commit nothing; report results**

No commit. Report counts per suite.
