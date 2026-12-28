# Phases 3–4 pre-release checklist

Phase 3 covers PRs #52–#74. Phase 4 code is merged in PRs #76–#88. Phase 5 implementation is merged in PRs #90–#112. See [State](STATE.md#phase-4-merge-evidence) for checked-in evidence and [Plan](PLAN.md#0-local-verification-gate) for the $0 local PR gate used for Phase 4 closeout and Phase 5.

## Database and deployment order

- [ ] Before deploying, audit GitHub repository ownership against the linked installations and confirm `is_private` against GitHub, including public discovery (PRs #56, #62).
- [ ] Apply the migrations in sequence on the release target after staging verification.
  1. Apply `0082_user_display_name` and verify `users.display_name` (PR #53).
  2. Before applying `0083_github_installation_unique`, audit duplicate non-null `github_installation_id` values, including soft-deleted orgs. Reconcile duplicates and confirm each installation belongs to one organization (PRs #62, #74).
  3. Apply `0084_scim_deactivated_members` before enabling SCIM reactivation (PR #52).
  4. Apply `0085_repair_0076_roi_metrics`. In staging, verify the upgrade and check the `roi_metrics` table, constraints, indexes and existing data. CI has upgrade, replay and data-preserving rollback proof on disposable PostgreSQL 16 (PR #70).
  5. Apply `0086_preview_cleanup_index` after `0085_repair_0076_roi_metrics` and before enabling preview cleanup (PR #84). Verify the partial index and cleanup in staging.
- [ ] Deploy the updated worker before the web application sends `preserve_organizations` on self-service purges. Review queued and in-flight purge jobs without that field and confirm which can proceed. Restart affected exports that aggregated on the old worker so delivery uses the current membership checks (PR #53).
- [ ] Reconcile existing duplicate Slack workspace rows and confirm that the retained installation belongs to the intended org (PR #62).

## P3-01 live security verification

- [ ] In staging, identify the actual runtime and replica/read DB roles, including inherited roles, and inspect superuser status, `BYPASSRLS`, table ownership and any owner bypass. Confirm that both read and write paths enforce tenant isolation with deployed credentials.
- [ ] Verify that `current_app_org_id()` receives the correct transaction-local organization context on all tenant paths and clears it before a pooled connection is reused. Exercise scoped reads and writes, missing context, and cross-org access.
- [ ] Verify SCIM, SSO, Slack and worker bootstrap paths that resolve an organization before entering tenant scope. Establish and test their intended access before removing `OR current_app_org_id() IS NULL` from the 19 existing tenant policies and enabling RLS with policies on the 30 uncovered tenant tables. Record staging evidence for both changes before production rollout.
- [ ] Add and verify an idempotent forward SQL migration for `compliance_logs`. Verify clean schema application and upgrades, including preservation of existing data on installations where the table is already present.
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
- [ ] Disable Vercel Git auto-deploy hooks in the applicable projects. Have the owner promote the hardened workflow files to default branch `main` and confirm pushes there stop firing legacy auto-deploys (PR #67). Include the manual-only definitions of `ci.yml`, `pr.yml` and `e2e.yml` on the default branch so GitHub can dispatch them for the release ref. [GitHub manual workflow requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
- [ ] Reconcile the deployment registry before release. This is held for Phase 7 pending owner confirmation of the target registry. `.github/workflows/deploy.yml` publishes `ghcr.io/mayank-radadiya/temporal-worker:<commit-SHA>` and `ghcr.io/mayank-radadiya/temporal-worker:latest`. `k8s/web-deployment.yaml` uses `us-docker.pkg.dev/devorbit-prod/devorbit-registry/devorbit-web:latest`. `k8s/worker-deployment.yaml` uses `us-docker.pkg.dev/devorbit-prod/devorbit-registry/temporal-worker:latest`. `k8s/kustomization.yaml` also selects those Artifact Registry images with `latest` tags. Verify the selected registry and image digests match the deployed web and worker. Update the `deploy.yml` `ci_gate` to accept successful manual CI on the selected commit before release. It currently requires a successful `ci.yml` run with `--event push` for that SHA.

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

- [ ] Have the owner promote the manual-only `.github/workflows/{ci,pr,e2e}.yml` definitions to default branch `main`. GitHub requires the workflow file on the default branch before dispatch against `v2.0.0`. [GitHub manual workflow requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
- [ ] Run a single verification pass on the final `v2.0.0` release candidate using the free monthly Actions quota. Keep the branch tip fixed while dispatching. Record the printed SHA and confirm both run links report that SHA and the `workflow_dispatch` event. The `pr.yml` definition is also available for manual dispatch. This pass uses `ci.yml` and `e2e.yml`.

  ```sh
  git fetch origin v2.0.0 &&
    git rev-parse FETCH_HEAD &&
    gh workflow run ci.yml --ref v2.0.0 &&
    gh workflow run e2e.yml --ref v2.0.0
  ```

- [ ] Confirm `ci.yml` passes live PostgreSQL 16 and Redis integration, schema application and migration `0085` upgrade, replay and rollback verification. Record staging proof for the ordered migrations and representative cross-org data isolation, confirm all web replicas use the same Redis and approval replay claims are atomic, and verify shared Redis limits if AI solvability scoring is enabled.
- [ ] Confirm `e2e.yml` passes all Playwright specs below on Chromium, Firefox and WebKit with disposable PostgreSQL 16 and Redis. Check Phase 5 routes for smoke and horizontal overflow and collect P2-16 screenshots of every screen at 375, 768, 1280 and 1440 px in light and dark. Before dispatch, arrange artifact retention on successful runs and manual capture for screens, widths or themes the existing specs omit. The current workflow uploads the Playwright report on failure. Include the deferred run review SSE assertion.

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

- [ ] Before production deploy, resolve the held Phase 7 registry and `ci_gate` work above. Confirm the target registry with the owner, reconcile GHCR publishing with the Artifact Registry manifests and require successful manual CI for the selected SHA instead of `--event push` evidence.
