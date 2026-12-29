# v2.0.0 pre-release checklist

Phase 3 covers PRs #52–#74. Phase 4 code is merged in PRs #76–#88. Phase 5 implementation is merged in PRs #90–#112. The [pre-release checkpoint](STATE.md#pre-release-checkpoint) records the five follow-up merges (#117–#121), full SHAs and local gate counts. See the [local verification plan](PLAN.md#0-local-verification-gate) for the $0 PR gate.

## Database and deployment order

- [ ] Before deploying, audit GitHub repository ownership against the linked installations and confirm `is_private` against GitHub, including public discovery (PRs #56, #62).
- [ ] Apply the migrations in sequence on the release target after staging verification.
  1. Apply `0082_user_display_name` and verify `users.display_name` (PR #53).
  2. Before applying `0083_github_installation_unique`, audit duplicate non-null `github_installation_id` values, including soft-deleted orgs. Reconcile duplicates and confirm each installation belongs to one organization (PRs #62, #74).
  3. Apply `0084_scim_deactivated_members` before enabling SCIM reactivation (PR #52).
  4. Apply `0085_repair_0076_roi_metrics`. In staging, verify the upgrade and check the `roi_metrics` table, constraints, indexes and existing data. CI has upgrade, replay and data-preserving rollback proof on disposable PostgreSQL 16 (PR #70).
  5. Apply `0086_preview_cleanup_index` after `0085_repair_0076_roi_metrics` and before enabling preview cleanup (PR #84). Verify the partial index and cleanup in staging.
  6. Apply `0087_compliance_logs` (PR #117, `5c4569dc`) before relying on compliance log archival. Verify creation on a clean database and preservation of existing rows on upgrade.
- [ ] Deploy the updated worker before the web application sends `preserve_organizations` on self-service purges. Review queued and in-flight purge jobs without that field and confirm which can proceed. Restart affected exports that aggregated on the old worker so delivery uses the current membership checks (PR #53).
- [ ] Reconcile existing duplicate Slack workspace rows and confirm that the retained installation belongs to the intended org (PR #62).

## P3-01 live security verification

**Strict RLS migrations are HELD.** Complete live staging verification with deployed credentials before writing or applying enforcement SQL. Draft SQL must stay unapplied. The hold covers enabling RLS and policies on 30 uncovered tenant tables and removing `OR current_app_org_id() IS NULL` from 19 existing policies. Of the 30, 17 scope directly by `org_id`, 11 through `repos`, and two through `chat_sessions` or `webhooks`. [Static coverage audit](../../packages/db/tests/rls-coverage.test.ts)

### Read-only database inspection

Run these SELECTs in staging using the actual web writer, web reader/replica, API and worker credentials. Record each connection's effective role and compare role memberships, table owners, forced RLS flags, policies and function definition. Review inherited privileges and roles the login can assume. An empty `compliance_logs` result means the table is absent from the application schemas on that connection.

```sql
SELECT current_database() AS database_name, session_user, current_user;

SELECT rolname, rolcanlogin, rolinherit, rolsuper, rolbypassrls
FROM pg_catalog.pg_roles
ORDER BY rolname;

SELECT member.rolname AS member, granted.rolname AS granted_role
FROM pg_catalog.pg_auth_members AS m
JOIN pg_catalog.pg_roles AS member ON member.oid = m.member
JOIN pg_catalog.pg_roles AS granted ON granted.oid = m.roleid
ORDER BY member.rolname, granted.rolname;

SELECT schemaname, tablename, tableowner, rowsecurity
FROM pg_catalog.pg_tables
WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
  AND tablename = 'compliance_logs'
ORDER BY schemaname;

SELECT n.nspname AS schema_name, c.relname AS table_name, r.rolname AS owner,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_roles AS r ON r.oid = c.relowner
WHERE c.relkind IN ('r', 'p')
  AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND n.nspname NOT LIKE 'pg_toast%'
  AND n.nspname NOT LIKE 'pg_temp_%'
ORDER BY n.nspname, c.relname;

SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_catalog.pg_policies
ORDER BY schemaname, tablename, policyname;

SELECT n.nspname AS schema_name, r.rolname AS owner, p.prosecdef AS security_definer,
       pg_catalog.pg_get_functiondef(p.oid) AS definition
FROM pg_catalog.pg_proc AS p
JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
JOIN pg_catalog.pg_roles AS r ON r.oid = p.proowner
WHERE p.proname = 'current_app_org_id' AND p.prokind = 'f'
ORDER BY n.nspname;
```

### Bootstrap and unscoped callers to verify

These paths were traced in the release source. Some identify the tenant from an external key. Others already have an organization ID or SQL predicate and still need explicit transaction scope.

- **SCIM.** `verifyScimToken` looks up `scim_tokens` by token digest and route org before authentication, loads the active enterprise org, and updates last-used through the bare client. Collection `GET` and `POST` list or create directory members, with `POST` checking the `scim_deactivated_members` tombstone. Item `GET`, `PUT`, `PATCH` and `DELETE` use `findDirectoryUser`, `updateDirectoryUser`, `reactivateScimMembership` or `removeScimMembership` for lookups and changes. `grantScimMembership` removes the tombstone and `removeScimMembership` inserts it. Verify the token bootstrap, last-used update and directory transactions. [Token verifier](../../apps/web/src/lib/scim.ts), [collection route](../../apps/web/src/app/api/scim/v2/%5BorgId%5D/Users/route.ts), [item route](../../apps/web/src/app/api/scim/v2/%5BorgId%5D/Users/%5BuserId%5D/route.ts), [membership transactions](../../apps/web/src/lib/scim-memberships.ts)
- **SSO.** `findActiveConnectionByDomain` maps an operator-approved domain to an org and reads `sso_connections` with an active-org check. This is used by `handleInit` and `handleCallback` (each reached by `GET` and `POST`), and by `isSsoEnforcedForEmail` through `assertSsoNotEnforced` on the ordinary sign-in path. Verify discovery, login enforcement, and the callback's `jitProvisionUser` membership insert. [Connection lookup](../../apps/web/src/lib/sso/connections.ts), [enforcement](../../apps/web/src/lib/sso/enforcement.ts), [auth hook](../../apps/web/src/lib/auth.ts), [init route](../../apps/web/src/app/api/auth/sso/init/route.ts), [callback route](../../apps/web/src/app/api/auth/sso/callback/route.ts)
- **Slack.** Commands `POST` and events `POST` map the signed Slack team ID to `slack_installations`. Actions `POST` reads the installation using the signed action org value and then checks the workspace, member and run. Verify both alias routes, command `routeSlackCommand` and its `resolveSlackUserToMember` lookup shared with actions, event intake, and the OAuth callback `GET` cross-org team uniqueness lookup before its upsert. [Commands](../../apps/web/src/app/api/slack/commands/route.ts), [events](../../apps/web/src/app/api/webhooks/slack/events/route.ts), [events alias](../../apps/web/src/app/api/slack/events/route.ts), [actions](../../apps/web/src/app/api/slack/actions/route.ts), [interactions alias](../../apps/web/src/app/api/webhooks/slack/interactions/route.ts), [command handlers](../../apps/web/src/lib/slack/command-handlers.ts), [member lookup](../../apps/web/src/lib/slack/user-mapping.ts), [OAuth callback](../../apps/web/src/app/api/slack/oauth/callback/route.ts)
- **GitHub webhooks.** Receiver `POST` verifies the request and passes it to `processWebhookAsync`. GitHub deduplication uses Redis. `handleInstallationEvent` maps the installation to `orgs`. `handlePushEvent`, `handleIssuesEvent`, `handlePullRequestEvent`, `handlePullRequestReviewEvent`, `handleDeploymentStatusEvent`, `lookupActiveRepo` (check and workflow runs), `enqueuePrComment` and `handleDevorbitCommentCommand` look up repositories before tenant scope. Also verify PR-close `teardownPreviewByBranch`, `recordMergedPRLeadTime`, `recordMergedPRSizeMetrics` and `recordRoiMetric`. [Receiver](../../apps/web/src/app/api/github/webhooks/route.ts), [router](../../apps/web/src/lib/webhook-router.ts), [installation](../../apps/web/src/lib/webhooks/installation.ts), [push](../../apps/web/src/lib/webhooks/push.ts), [issues](../../apps/web/src/lib/webhooks/issues.ts), [pull request](../../apps/web/src/lib/webhooks/pull_request.ts), [PR review](../../apps/web/src/lib/webhooks/pull_request_review.ts), [deployment status](../../apps/web/src/lib/webhooks/deployment_status.ts), [CI failures](../../apps/web/src/lib/webhooks/ci_failures.ts), [PR comments](../../apps/web/src/lib/webhooks/pr_comments.ts), [ChatOps](../../apps/web/src/lib/github/commands.ts), [preview teardown](../../apps/web/src/lib/preview-teardown.ts), [ROI capture](../../apps/web/src/lib/roi/persist.ts)
- **Stripe, inbound email and incidents.** Stripe `POST` routes signed events to `handleCheckoutSessionCompleted`, `handleSubscriptionUpdated` and `handleSubscriptionDeleted`. Verify the customer-to-org lookup in `findOrgIdByStripeCustomer` and the tenant updates, including `resumePausedRuns`. Inbound email `POST` verifies the provider and signed sender token before reading `users`, `org_memberships`, `repos` and `intake_records` or inserting intake. Incidents `POST` resolves a repo by ID or name before querying deployments and writing incidents. [Stripe](../../apps/web/src/app/api/webhooks/stripe/route.ts), [inbound email](../../apps/web/src/app/api/webhooks/inbound-email/route.ts), [incidents](../../apps/web/src/app/api/webhooks/incidents/route.ts)
- **Outbound delivery and internal dispatch.** Internal webhook `POST` calls `dispatchWebhookEvent`, whose `findSubscribedWebhooks` reads `webhooks` by org and whose `logDelivery` inserts `webhook_deliveries`. Internal Slack `POST` calls `dispatchSlackMessage` to load the org installation. Verify the service credential, supplied tenant IDs and child row ownership. Temporal's `log_webhook_delivery_activity` and `check_and_deactivate_webhook_activity` access delivery rows by webhook ID. The latter also updates `webhooks` and reads memberships for notification. Internal repo `create-pr` and `cleanup-run` handlers (`POST`) bootstrap from repo ID, and the internal GitHub pulls review `POST` reads guardrails before dispatch. Internal intake draft and confirm `POST` handlers call `createDraftIssueFromIntake` and `confirmDraftIssue` for intake or repo ID lookups. [Webhook route](../../apps/web/src/app/api/internal/webhooks/dispatch/route.ts), [webhook dispatch](../../apps/web/src/lib/webhooks/dispatch.ts), [Slack route](../../apps/web/src/app/api/internal/slack/dispatch/route.ts), [Slack dispatch](../../apps/web/src/lib/slack/dispatch.ts), [delivery activities](../../apps/api/app/activities/webhook_activities.py), [PR creation](../../apps/web/src/app/api/internal/repos/%5BrepoId%5D/create-pr/route.ts), [run cleanup](../../apps/web/src/app/api/internal/repos/%5BrepoId%5D/cleanup-run/route.ts), [pulls review](../../apps/web/src/app/api/internal/github/pulls/review/route.ts), [intake draft](../../apps/web/src/app/api/internal/intake/draft/route.ts), [intake confirm](../../apps/web/src/app/api/internal/intake/confirm/route.ts), [intake helpers](../../apps/web/src/lib/intake/draft-issue.ts)
- **Scheduled work.** Cron `GET` delegates to `POST` for both routes. `cleanupOrphanedPreviews` enumerates `runs`, and `sweepNegotiationQueue` enumerates `pr_negotiation_queue` before `processQueuedNegotiation` resolves each job. The Temporal entry point `main` calls `run_ingestion_worker` to register schedules. Also verify repo-ID bootstrap in `sync_repo_config_activity` and `sync_incremental_repo_config_activity`. For scheduled Temporal activities, verify `fetch_active_repo_ids_activity`, `calculate_repo_metrics_activity`, `upsert_repo_metrics_activity`, `audit_orphaned_data_activity`, `prune_old_logs_activity`, `hard_delete_expired_accounts_activity`, `extract_archivable_batches_activity`, `upload_archive_batch_activity`, `purge_archived_batches_activity`, `rotate_budget_periods_activity` and `extract_bigquery_deltas_activity`. These include cross-org scans and work keyed by repo or archive batch. [Preview cron](../../apps/web/src/app/api/cron/preview-cleanup/route.ts), [preview helper](../../apps/web/src/lib/preview.ts), [negotiation cron](../../apps/web/src/app/api/cron/negotiation-sweep/route.ts), [queue helper](../../apps/web/src/lib/pr_negotiation.ts), [worker entry point](../../apps/workers/temporal/main.py), [worker schedule registration](../../apps/api/app/workers/ingestion_worker.py), [config sync](../../apps/api/app/activities/config_sync.py), [metrics](../../apps/api/app/activities/metrics_activities.py), [audit](../../apps/api/app/activities/audit_activities.py), [retention](../../apps/api/app/activities/retention_activities.py), [archive](../../apps/api/app/activities/storage_activities.py), [budgets](../../apps/api/app/activities/budget_activities.py), [BigQuery](../../apps/api/app/activities/bigquery_activities.py)

- [ ] Verify that pre-tenant lookups use least-privilege access restricted to the authenticated external identifier. On tenant paths, set `app.current_org_id` with transaction-local `set_config('app.current_org_id', org_id, true)` on the same connection and transaction as the dependent queries. For cross-org jobs, verify narrowly scoped enumeration followed by per-tenant transactions or an explicitly authorized maintenance path. Exercise permitted reads and writes, missing context, wrong-tenant inputs, rollback and subsequent pool reuse. Record proof for the actual writer and reader roles before lifting either hold.
- [x] PR #117 added idempotent `0087_compliance_logs` forward DDL, journal entry, rollback and static regression coverage. [Merge SHA and local gate](STATE.md#pre-release-checkpoint)
- [ ] Verify clean schema application and upgrades in staging, including preservation of existing `compliance_logs` data when the table already exists. The rollback drops the table and its records.
- [ ] Verify trusted ingress normalizes client IP metadata and strips client-supplied forwarding headers. Confirm a missing IP gets no loopback exemption and all replicas share Redis. Exercise a staging Redis outage and obtain owner sign-off on the rate limiter's fail-open behavior and outage monitoring.

## Environment and secret parity

- [ ] Configure matching `INTERNAL_API_SECRET` across web, FastAPI and Temporal workers, including approval email, webhook and run operation callers. Confirm intended service-to-service calls succeed (PRs #59, #60, #63, #64, #71).
- [ ] Roll out the web app and SSE relay together (P1-01, PR #76). Set matching `SSE_TOKEN_SECRET`, web `NEXT_PUBLIC_SSE_URL`, shared `REDIS_URL` and relay `ALLOWED_ORIGIN` for the web origin. Verify authorized member streams work and nonmember claimers are limited to read-only tracking without restricted events.
- [ ] Configure matching `CRON_SECRET` in web and the scheduler. Verify authorized calls to both cron routes and 401 responses for missing or wrong credentials. Vercel uses `Authorization: Bearer`. The routes also accept `x-cron-secret` (PRs #59, #84).
- [ ] Configure a dedicated `MAGIC_LINK_SECRET` for both issuance and verification. Reissue outstanding approval links after switching keys (PRs #58, #71). Verify shared Redis replay protection in the manual pre-release step.
- [ ] Provision `AUTH_SECRET`, `JWT_SECRET`, `BETTER_AUTH_SECRET` and `ENCRYPTION_KEY` in the applicable services. Confirm the encryption key can decrypt existing records before deployment (PR #71).
- [ ] Configure `VAULT_ADDR`, `VAULT_TOKEN` and the Vault bootstrap, production sync, development and staging inputs listed in the [root environment example](../../.env.example). Validate intended destinations and hosted deployment configuration (PR #68).
- [ ] Inventory any real credentials corresponding to historical hardcoded or fixture values removed by PRs #68 and #71. Rotate affected credentials with the owning teams. Record only identifiers, owners and rotation status.
- [ ] Set `SSO_VERIFIED_DOMAINS` to a JSON object mapping operator-verified lowercase email domains to organization UUIDs. Verify HTTPS sign-in and the IdP callback with the secure verifier cookie (PR #54).
- [ ] Set the same dedicated `GITHUB_INSTALL_STATE_SECRET` of at least 32 characters across all web replicas and enable shared `REDIS_URL` for one-time state consumption (PR #74).
- [ ] Enable Vercel system environment variables on the project. In non-production scopes, set `PREVIEW_DATABASE_HOST` and explicit `DATABASE_READ_URL` alongside `DATABASE_URL` on the isolated non-production host. Keep `PROD_DATABASE_URL` and `PRODUCTION_DATABASE_URL` out of those scopes. Leave unused database URL aliases unset. Require the same isolated host and port for any configured `DATABASE_POOLED_URL`, `POSTGRES_URL`, `POSTGRES_URL_NON_POOLING` or `DATABASE_URL_UNPOOLED`. Use one TCP endpoint per URL and omit routing overrides. Confirm a manual Preview deployment uses only the intended DB (PRs #67, #73).

## GitHub App and deployment

- [ ] Arrange OAuth re-consent for existing GitHub users who link or provision installations so their tokens include `read:org` (PR #62).
- [ ] Set the Marketplace callback to `/api/github/callback` and verify an authorized user must explicitly choose **Create organization** to provision an org (PR #74).
- [ ] Follow the uninstall or stale-install disconnect flow before replacing any org's linked installation ID (PR #74).
- [ ] Configure GitHub's `Production` environment protection rules and allowed deployment branches. Confirm the deployment workflows are manual and use the intended policies (PR #67).
- [ ] Follow [Promote dispatch definitions to main](#promote-dispatch-definitions-to-main), including the Vercel hook and legacy Actions checks (PR #67).
- [x] PR #121 resolved registry and CI-gate alignment. The manual `deploy.yml` publishes the worker's SHA and `latest` tags to `us-docker.pkg.dev/devorbit-prod/devorbit-registry/temporal-worker`. Its `ci_gate` requires green `ci.yml` evidence from `workflow_dispatch` or `push` for the exact dispatch SHA and branch. Configure `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_SERVICE_ACCOUNT` in the production environment, or `GCP_SA_KEY` as fallback. The service account needs Artifact Registry write access. `gke-deploy.yml` defaults to `us-docker.pkg.dev` and accepts the optional `GAR_HOST` repository variable. The worker publishing host in `deploy.yml` is fixed to the default.

## Sandbox, worker and previews

- [ ] Drain legacy Docker-backed runs before the P1-09 rollout. On the intended remote execution environment, install the API's optional `e2b` extra and set `SANDBOX_PROVIDER=e2b` and `E2B_API_KEY`. Verify live checkout, publish, pause and takeover through E2B, plus clean refusal when remote execution is disabled or unavailable (PR #77).
- [ ] Configure `PROD_WORKER_URL` and verify `PROD_WORKER_URL/health` returns worker readiness. Verify Kubernetes startup and liveness at `/health/live` and readiness at `/health/ready` on the named health port (default `WORKER_HEALTH_PORT=8080`). Confirm the deployed image uses `apps/workers/temporal/main.py` and schedules appear registered in readiness (PRs #81, #88).
- [ ] Verify preview deploy and destroy against the staging `PREVIEW_PROVIDER_URL`. The provider must return a completed 2xx JSON receipt with `{"ok":true}` and confirm destroy for an already-absent run. Exercise failed destroy retry, verify cleanup counts only confirmed teardown, and reconcile historical active rows with no provider resource. Apply `0086_preview_cleanup_index` first and keep the preview DB isolated (PR #84).
- [ ] Confirm deployed Temporal address, namespace, TLS, API key and task queue parity across callers and workers. `apps/api/app/workers/ingestion_worker.py` calls `Client.connect(address)`. `apps/web/src/lib/temporal.ts` also connects by address without specifying a namespace or Cloud credentials. The default queue in the code and env examples is `devorbyx-ingestion-queue`, while `k8s/configmap.yaml` specifies `TEMPORAL_NAMESPACE=devorbit.production` and `TEMPORAL_TASK_QUEUE=devorbit-tasks`. Prove the deployed worker polls the intended queue and registers or updates all six schedule IDs in the intended namespace before relying on hosted schedules.

### P1-10 schedule configuration

Vercel reads [`apps/web/vercel.json`](../../apps/web/vercel.json) at deploy time. From the repo root, set the applicable Vercel overrides in the shell and run `bun scripts/sync-vercel-crons.ts` to regenerate that file. `--print` previews the generated JSON. Vercel picks up the regenerated schedule on deployment. The committed jobs run once per day. Confirm the Vercel plan and timing limits before using more frequent overrides.

The worker registers the six Temporal schedules at startup in [`ingestion_worker.py`](../../apps/api/app/workers/ingestion_worker.py). Their runtime overrides are read as five-field numeric UTC cron expressions by [`schedule_config.py`](../../apps/api/app/core/schedule_config.py).

| Scheduler | Path or schedule ID           | Environment override              | Default UTC                     |
| --------- | ----------------------------- | --------------------------------- | ------------------------------- |
| Vercel    | `/api/cron/preview-cleanup`   | `CRON_PREVIEW_CLEANUP_SCHEDULE`   | `10 3 * * *` (daily 03:10)      |
| Vercel    | `/api/cron/negotiation-sweep` | `CRON_NEGOTIATION_SWEEP_SCHEDULE` | `40 3 * * *` (daily 03:40)      |
| Temporal  | `daily-repo-metrics`          | `TEMPORAL_METRICS_CRON`           | `0 0 * * *` (daily 00:00)       |
| Temporal  | `daily-retention-sweep`       | `TEMPORAL_RETENTION_SWEEP_CRON`   | `0 0 * * *` (daily 00:00)       |
| Temporal  | `audit-log-archive-daily`     | `TEMPORAL_AUDIT_ARCHIVE_CRON`     | `0 0 * * *` (daily 00:00)       |
| Temporal  | `data-retention-daily`        | `TEMPORAL_DATA_RETENTION_CRON`    | `0 3 * * *` (daily 03:00)       |
| Temporal  | `budget-period-rotation`      | `TEMPORAL_BUDGET_ROTATION_CRON`   | `15 0 * * *` (daily 00:15)      |
| Temporal  | `bigquery-sync-hourly`        | `TEMPORAL_BIGQUERY_EXPORT_CRON`   | `0 * * * *` (top of every hour) |

## Inbound email

- [ ] Keep `INBOUND_EMAIL_INTAKE_ENABLED=false` by default. Enable it in staging for the live test of the authenticated outbound issuer from PR #82. Keep production disabled until staging delivery and reply verification pass.
- [ ] Configure `RESEND_WEBHOOK_SECRET`, `RESEND_API_KEY`, dedicated `INBOUND_EMAIL_TOKEN_SECRET`, `INBOUND_EMAIL_FROM` and `INBOUND_EMAIL_REPLY_TO_DOMAIN` in the intended environments (PRs #60, #82).
- [ ] In staging, send through `POST /api/orgs/[orgId]/intake/email`, reply through the real Resend webhook flow and confirm a pending intake. Verify the Resend Receiving API returns a provider-supplied `authentication` object with `spf`, `dkim` and `dmarc` each set to `pass`. Confirm missing or failed verdicts and invalid or expired signed tokens block intake (PRs #60, #82).

## Invite and approval email delivery

- [x] PR [#96](https://github.com/Mayank-Radadiya/DevOrbyx/pull/96) (`cd4c8f8b`) made `sendInviteEmail` and `sendApprovalMagicLinkEmail` fail closed in production when `RESEND_API_KEY` is missing. The offline success mock is limited to non-production. Invitation and approval routes surface delivery failures.
- [ ] Configure a live staging `RESEND_API_KEY` and verify invitation and approval delivery. Complete the [inbound email](#inbound-email) staging checks for Resend’s SPF, DKIM and DMARC `authentication` verdicts.

## Release QA

- [ ] Exercise directory provisioning, budgets, repos and issues, metrics and provenance, and approvals using the intended roles and organizations (PRs #52, #55, #57, #61, #63).
- [ ] Check the Marketplace confirmation page (PR #74) and pre-hydration button and avatar fixes (PR #67) at 375, 768, 1280 and 1440 px in light and dark themes.
- [ ] Verify organization email invites, pending invites and acceptance with the intended roles after the member UI migration (PR #79). Preserve the authorization checks that retired the direct-add member flow (PR #54).

## Manual pre-release verification

- **Resolved by #118 (`e5e31675`).** Guardrail templates enter create mode and submit without an empty edit ID (#112). The docs fallback uses canonical `/developers/api` after the parked `docs.devorbit.com` returned 403, and preserves the `NEXT_PUBLIC_DOCS_URL` override (#92). The pinned run feed scrolls smoothly with standard motion and honors `prefers-reduced-motion` (#101). The live SSE connection assertion remains part of P2-16.
- **Deferred post-`v2.0.0`.** Webhook delivery resend and test actions (#109) are new feature work.

- [x] PR #119 fixed DB typecheck and retained E2E artifacts. PR #120 made guardrails PostgreSQL opt-in, with `0082_user_display_name.sql` matching the schema and `0076` still the latest generated snapshot. CI uses `devorbyx_dev`, so the guardrails live case stays skipped without the matching loopback `devorbyx_test` configuration. See the [pre-release checkpoint](STATE.md#pre-release-checkpoint).
- [ ] Keep Phase 6 features held until after `v2.0.0` ships.

### Promote dispatch definitions to main

The repository owner runs this workflow-only PR from a clean worktree before the quota pass. GitHub requires a dispatch definition on the default branch, while `--ref v2.0.0` selects the release code. Before opening the promotion PR, pause legacy pull request validation on `main` if it would consume the quota and coordinate disabling Vercel Git auto-deploy hooks. Before merging, account for all legacy triggers on `main`. The current `production-deploy.yml` has a direct `push` trigger for `main`; disable it in Actions, or include its manual-only release definition in the owner-approved workflow promotion. Also account for legacy `deploy.yml` reacting to completed CI on `main` and the path-filtered GKE push trigger if the deployment definitions stay on `main` unchanged. [GitHub manual workflow requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

```sh
git fetch origin && git switch -c chore/promote-manual-workflows origin/main &&
  git checkout origin/v2.0.0 -- .github/workflows/ci.yml .github/workflows/pr.yml .github/workflows/e2e.yml
```

If using the default-branch definitions to dispatch deployments, stage the manual deployment definitions before committing.

```sh
git checkout origin/v2.0.0 -- .github/workflows/deploy.yml .github/workflows/gke-deploy.yml
```

For the legacy direct push workflow, the owner can disable that specific workflow before the merge.

```sh
gh workflow disable production-deploy.yml
```

Review the staged file list. It should contain only the selected workflow files. Open the promotion PR, review it and have the owner merge after the trigger checks above.

```sh
git diff --cached --name-only
git commit -m "chore(ci): promote manual workflow definitions"
git push -u origin chore/promote-manual-workflows
gh pr create --base main --head chore/promote-manual-workflows \
  --title "chore(ci): promote manual workflow definitions" \
  --body "Promote the release branch workflow definitions so the owner can dispatch validation on v2.0.0. Application code is unchanged."
gh pr merge chore/promote-manual-workflows --squash
```

After the merge, verify the promoted definitions are manual-only, inspect remaining deployment triggers, and check that the merge push on `main` kicked off no automatic validation or deployment. Re-enable any promoted workflows paused for the transition after confirming their manual-only triggers.

```sh
git fetch origin
git diff origin/main^ origin/main --name-only
git grep -nE '^on:|^  (push|pull_request|workflow_run|workflow_dispatch):' origin/main -- .github/workflows/
gh workflow list --all
gh run list --branch main --commit "$(git rev-parse origin/main)" --event push
```

### Jan 1 dispatch and artifact retrieval

Run one CI pass and one E2E pass on January 1, 2027, using the free monthly Actions quota. Skip `pr.yml`. Its validation coverage is fully redundant with `ci.yml` and `e2e.yml`: CI runs formatting, lint, typecheck, migration, tests, build, docs links and schema integrity, and E2E runs the same Playwright suite on Chromium, Firefox and WebKit. CI also runs `test_secret_scripts.sh` and `verify-0085-replay.ts`. [CI](../../.github/workflows/ci.yml), [PR Validation](../../.github/workflows/pr.yml), [E2E](../../.github/workflows/e2e.yml)

From the repo root, pin the release SHA for evidence and keep the branch tip fixed through both dispatches.

```sh
git fetch origin v2.0.0 &&
  RELEASE_SHA=$(git rev-parse FETCH_HEAD) &&
  git rev-parse FETCH_HEAD &&
  gh workflow run ci.yml --ref v2.0.0 &&
  gh workflow run e2e.yml --ref v2.0.0
```

In the same shell, list both dispatches and record the URLs, SHA and run IDs. Wait for the new runs to appear in the lists before choosing IDs.

```sh
gh run list --workflow ci.yml --branch v2.0.0 --commit "$RELEASE_SHA" --event workflow_dispatch \
  --json databaseId,headSha,headBranch,event,status,conclusion,url
gh run list --workflow e2e.yml --branch v2.0.0 --commit "$RELEASE_SHA" --event workflow_dispatch \
  --json databaseId,headSha,headBranch,event,status,conclusion,url
```

Replace the two ID placeholders with the `databaseId` values for the new runs, then track both results and download E2E output within seven days.

```sh
CI_RUN_ID=REPLACE_WITH_CI_DATABASE_ID
E2E_RUN_ID=REPLACE_WITH_E2E_DATABASE_ID
gh run watch "$CI_RUN_ID" --exit-status
gh run watch "$E2E_RUN_ID" --exit-status
gh run download "$E2E_RUN_ID" --name playwright-report --dir "./p2-16-evidence/$E2E_RUN_ID"
```

PR #119 (`104c23a2`) added `if: always()` for the `playwright-report` artifact, which includes `playwright-report/` and `test-results/`. Successful runs retain P2-16 screenshots attached by the specs. Record the artifact location and capture any missing screen, width or theme on the same release SHA. [E2E artifact step](../../.github/workflows/e2e.yml)

### Release evidence

- [ ] Confirm `ci.yml` passes live PostgreSQL 16 and Redis integration, schema application and migration `0085` upgrade, replay and rollback verification. Record staging proof for the ordered migrations and representative cross-org data isolation, confirm all web replicas use the same Redis and approval replay claims are atomic, and verify shared Redis limits if AI solvability scoring is enabled.
- [ ] Confirm `e2e.yml` passes all Playwright specs below on Chromium, Firefox and WebKit with disposable PostgreSQL 16 and Redis. Check Phase 5 routes for smoke and horizontal overflow and collect P2-16 screenshots of every screen at 375, 768, 1280 and 1440 px in light and dark. Use the downloaded attachments for visual QA and capture any matrix gaps. Include the deferred run review SSE assertion.

  - `tests/e2e/admin.spec.ts`
  - `tests/e2e/analytics-adblocker.spec.ts`
  - `tests/e2e/auth-screens.spec.ts`
  - `tests/e2e/billing.spec.ts`
  - `tests/e2e/dashboard-overview.spec.ts`
  - `tests/e2e/dashboard-shell.spec.ts`
  - `tests/e2e/explore.spec.ts`
  - `tests/e2e/onboarding.spec.ts`
  - `tests/e2e/remaining-settings.spec.ts`
  - `tests/e2e/repo-chat.spec.ts`
  - `tests/e2e/repo-connect.spec.ts`
  - `tests/e2e/runs.spec.ts`
  - `tests/e2e/status.spec.ts`
  - `tests/e2e/team-invites.spec.ts`

- [ ] Before production deploy, use green CI evidence for the exact dispatch branch and SHA. Verify the deployed web and worker image digests against the intended Artifact Registry images.
