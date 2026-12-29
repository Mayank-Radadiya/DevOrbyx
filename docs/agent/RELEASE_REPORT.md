# v2.0.0 release report

**Draft. Owner actions and the Jan 1 CI/E2E release verification pass are pending.**

## Completed milestones

| Milestone                  | Merged scope and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 4, #76–#89           | Hardened claim tracking, session and consent handling, signed email intake and remote sandbox execution. Shipped worker, preview, scheduling, performance and database isolation fixes. PR [#89](https://github.com/Mayank-Radadiya/DevOrbyx/pull/89) (`fe8773c01da61b6246e33c53e19b480be4d039a7`) recorded the closeout and manual validation workflows. [Phase 4 merge evidence](STATE.md#phase-4-merge-evidence)                                                                                                                                                                   |
| Phase 5, #90–#112 and #114 | Completed P2-01–P2-15, including public pages, workspace and repository screens, settings, and dashboard regressions. PR [#114](https://github.com/Mayank-Radadiya/DevOrbyx/pull/114) (`f0d4a2f123c830b413db4d5a34160b78f7b0209d`) recorded the closeout. P2-16 screenshots and visual QA are due in the pre-release pass. [Phase 5 local gate evidence](PLAN.md#phase-5-local-gate-evidence)                                                                                                                                                                                         |
| Phase 7, #113 and #115     | P3-02 consolidated Drizzle configuration and GKE manifests in PR [#113](https://github.com/Mayank-Radadiya/DevOrbyx/pull/113) (`71dc8f40138460d60e0dacc5f158a3e221914a9a`), with 70 focused tests passed. P3-01 merged CSP and rate-limit hardening and the static RLS audit in PR [#115](https://github.com/Mayank-Radadiya/DevOrbyx/pull/115) (`015dab9d6c1b3e6d715704f69e24511f09a9301b`). The Astra 6.3 high-effort review audited 151 files and 201 exports with zero declined. The recorded gate passed 398 web and 49 DB tests (447 total), with zero lint errors or warnings. |

PRs #117–#121 are merged. See the [pre-release checkpoint](STATE.md#pre-release-checkpoint) for all five exact merge SHAs and recorded local gate counts.

## Security posture

- **CSP.** [Next configuration](../../apps/web/next.config.ts) denies framing with `frame-ancestors 'none'` and `X-Frame-Options: DENY`, and blocks inline event handlers via `script-src-attr 'none'`. Next bootstrap and Flight inline scripts and inline styles remain because nonce adoption requires dynamic rendering. Eval is development-only. Stripe, GitHub, Sentry and SSE origins and `@devorbyx/db/nonprod-db-guard` are preserved.
- **Rate limits.** CLI verification shares the 5/min authentication IP budget, and missing IP metadata loses the loopback exemption. Slack actions, commands and events have a 100/min IP boundary. GitHub callback GET and POST share a 5/min authenticated-user budget before state consumption. Sensitive budgets cover audit and privacy exports, invite acceptance and public intake draft/confirm. Plan and run budgets cover AI chat/ask, plan edits and regeneration, docs, local scans, ingestion, indexing, sync and remediations. Run, rerun, plan and CI fixes check both actor and organization at the handler. Trusted ingress and Redis outage behavior require staging proof.
- **Phase 4 controls.** P1-01 limits claimers to server-enforced read-only tracking and scoped SSE. P1-02 preserves claim assignments when Temporal dispatch is uncertain. P1-03 validates sessions and fails closed on consent. P1-04 rejects the retired demo login. P1-09 refuses execution when E2B is disabled or unavailable. P1-12 ships opt-in signed inbound-email replies. [Phase 4 merge evidence](STATE.md#phase-4-merge-evidence)
- **Resend.** Production invitation and approval email fails closed when `RESEND_API_KEY` is missing (PR [#96](https://github.com/Mayank-Radadiya/DevOrbyx/pull/96)). Keep inbound intake disabled in production until staging proves real delivery, signed replies and provider-supplied SPF, DKIM and DMARC verdicts. [Inbound email checklist](ROLLOUT_CHECKLIST.md#inbound-email)
- **Open high-priority RLS finding.** The [static audit](../../packages/db/tests/rls-coverage.test.ts) covers 59 physical tables, including 49 tenant or mixed-scope and 10 platform or identity tables. Thirty tenant tables lack both RLS and a policy (17 direct `org_id`, 11 via `repos`, two via `chat_sessions` or `webhooks`). All 19 with RLS and policies include `OR current_app_org_id() IS NULL`, permitting unscoped access. Hold enforcement DDL pending live verification of runtime and replica roles, `BYPASSRLS`, table ownership, transaction-local context, and SCIM, SSO, Slack, webhook, and scheduled or internal worker bootstrap. [Live security verification](ROLLOUT_CHECKLIST.md#p3-01-live-security-verification)
- **Forward schema gap resolved.** PR #117 (`5c4569dc`) added idempotent `0087_compliance_logs` forward DDL, journal and rollback. Staging clean-install and upgrade verification remain due. [Live security verification](ROLLOUT_CHECKLIST.md#p3-01-live-security-verification)

## Owner decisions and actions

- **Registry and deployment gate.** PR #121 resolved registry and CI-gate alignment. The manual `deploy.yml` publishes the worker's SHA and `latest` tags to `us-docker.pkg.dev/devorbit-prod/devorbit-registry/temporal-worker`. Its `ci_gate` requires green `ci.yml` evidence from `workflow_dispatch` or `push` for the exact dispatch SHA and branch. Configure `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_SERVICE_ACCOUNT` in the production environment, or `GCP_SA_KEY` as fallback. The service account needs Artifact Registry write access. `gke-deploy.yml` defaults to `us-docker.pkg.dev` and accepts the optional `GAR_HOST` repository variable. The worker publishing host in `deploy.yml` is fixed to the default. Verify deployed web and worker digests. [Deployment prerequisites](ROLLOUT_CHECKLIST.md#github-app-and-deployment)
- **Phase 6.** New features are held until after `v2.0.0` ships and the owner approves scope. [Phase 6 plan](PLAN.md#phase-6-new-features)
- **Vercel cron tier.** Confirm Hobby with the once-daily schedules or Pro if the intended cadence requires it. Verify timing limits before changing the schedules. [Schedule configuration](ROLLOUT_CHECKLIST.md#p1-10-schedule-configuration)
- **Credential rotation.** Identify and rotate any real credentials corresponding to historical values removed in PRs #68 and #71 with the owning teams. Record identifiers, owners and rotation status. [Environment and secret prerequisites](ROLLOUT_CHECKLIST.md#environment-and-secret-parity)

## Pre-release fixes and deferrals

- **Resolved by #118 (`e5e31675`).** Guardrail templates enter create mode and submit without an empty edit ID (#112). The docs fallback uses canonical `/developers/api` after the parked `docs.devorbit.com` returned 403, and preserves the `NEXT_PUBLIC_DOCS_URL` override (#92). The pinned run feed scrolls smoothly with standard motion and honors `prefers-reduced-motion` (#101). The live SSE connection assertion remains part of P2-16.
- **Deferred post-`v2.0.0`.** Webhook delivery resend and test actions (#109) are new feature work.

- **Resolved by #119 (`104c23a2`) and #120 (`ba2599be`).** DB typecheck passes, E2E uploads on green runs, and guardrails uses an offline audit stub and opt-in loopback Postgres. `0082_user_display_name.sql` matches Drizzle and the journal, and the latest generated snapshot is `0076`. CI uses `devorbyx_dev` so the live guardrails case stays skipped unless the CI inputs explicitly match loopback `devorbyx_test`.

## Manual pre-release verification

Follow the owner's [workflow-only promotion commands](ROLLOUT_CHECKLIST.md#promote-dispatch-definitions-to-main) before dispatch. Verify that pushes to `main` no longer start automatic validation or deployment.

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

- [ ] Before production deploy, confirm successful CI for the exact dispatch branch and SHA, and verify the deployed web and worker image digests against Artifact Registry.

- [ ] Finish the [rollout prerequisites](ROLLOUT_CHECKLIST.md), including the live RLS gate, staging migration verification and staging email proof. Complete the P2-16 accessibility and performance pass, record both workflow run links, the screenshot artifact locations and the final SHA, and review the [README](../../README.md) and [root environment example](../../.env.example) against the release configuration.
