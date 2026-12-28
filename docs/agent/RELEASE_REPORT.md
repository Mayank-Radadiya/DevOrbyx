# v2.0.0 release report

**Draft — pending owner decisions & single manual `workflow_dispatch` pre-release run (not yet released)**

## Completed milestones

| Milestone                  | Merged scope and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 4, #76–#89           | Hardened claim tracking, session and consent handling, signed email intake and remote sandbox execution. Shipped worker, preview, scheduling, performance and database isolation fixes. PR [#89](https://github.com/Mayank-Radadiya/DevOrbyx/pull/89) (`fe8773c01da61b6246e33c53e19b480be4d039a7`) recorded the closeout and manual validation workflows. [Phase 4 merge evidence](STATE.md#phase-4-merge-evidence)                                                                                                                                                                   |
| Phase 5, #90–#112 and #114 | Completed P2-01–P2-15, including public pages, workspace and repository screens, settings, and dashboard regressions. PR [#114](https://github.com/Mayank-Radadiya/DevOrbyx/pull/114) (`f0d4a2f123c830b413db4d5a34160b78f7b0209d`) recorded the closeout. P2-16 screenshots and visual QA are due in the pre-release pass. [Phase 5 local gate evidence](PLAN.md#phase-5-local-gate-evidence)                                                                                                                                                                                         |
| Phase 7, #113 and #115     | P3-02 consolidated Drizzle configuration and GKE manifests in PR [#113](https://github.com/Mayank-Radadiya/DevOrbyx/pull/113) (`71dc8f40138460d60e0dacc5f158a3e221914a9a`), with 70 focused tests passed. P3-01 merged CSP and rate-limit hardening and the static RLS audit in PR [#115](https://github.com/Mayank-Radadiya/DevOrbyx/pull/115) (`015dab9d6c1b3e6d715704f69e24511f09a9301b`). The Astra 6.3 high-effort review audited 151 files and 201 exports with zero declined. The recorded gate passed 398 web and 49 DB tests (447 total), with zero lint errors or warnings. |

## Security posture

- **CSP.** [Next configuration](../../apps/web/next.config.ts) denies framing with `frame-ancestors 'none'` and `X-Frame-Options: DENY`, and blocks inline event handlers via `script-src-attr 'none'`. Next bootstrap and Flight inline scripts and inline styles remain because nonce adoption requires dynamic rendering. Eval is development-only. Stripe, GitHub, Sentry and SSE origins and `@devorbyx/db/nonprod-db-guard` are preserved.
- **Rate limits.** CLI verification shares the 5/min authentication IP budget, and missing IP metadata loses the loopback exemption. Slack actions, commands and events have a 100/min IP boundary. GitHub callback GET and POST share a 5/min authenticated-user budget before state consumption. Sensitive budgets cover audit and privacy exports, invite acceptance and public intake draft/confirm. Plan and run budgets cover AI chat/ask, plan edits and regeneration, docs, local scans, ingestion, indexing, sync and remediations. Run, rerun, plan and CI fixes check both actor and organization at the handler. Trusted ingress and Redis outage behavior require staging proof.
- **Phase 4 controls.** P1-01 limits claimers to server-enforced read-only tracking and scoped SSE. P1-02 preserves claim assignments when Temporal dispatch is uncertain. P1-03 validates sessions and fails closed on consent. P1-04 rejects the retired demo login. P1-09 refuses execution when E2B is disabled or unavailable. P1-12 ships opt-in signed inbound-email replies. [Phase 4 merge evidence](STATE.md#phase-4-merge-evidence)
- **Resend.** Production invitation and approval email fails closed when `RESEND_API_KEY` is missing (PR [#96](https://github.com/Mayank-Radadiya/DevOrbyx/pull/96)). Keep inbound intake disabled in production until staging proves real delivery, signed replies and provider-supplied SPF, DKIM and DMARC verdicts. [Inbound email checklist](ROLLOUT_CHECKLIST.md#inbound-email)
- **Open high-priority RLS finding.** The [static audit](../../packages/db/tests/rls-coverage.test.ts) covers 59 physical tables, including 49 tenant or mixed-scope and 10 platform or identity tables. Thirty tenant tables lack both RLS and a policy (17 direct `org_id`, 11 via `repos`, two via `chat_sessions` or `webhooks`). All 19 with RLS and policies include `OR current_app_org_id() IS NULL`, permitting unscoped access. Hold enforcement DDL pending live verification of runtime and replica roles, `BYPASSRLS`, table ownership, transaction-local context, and SCIM, SSO, Slack and worker bootstrap. [Live security verification](ROLLOUT_CHECKLIST.md#p3-01-live-security-verification)
- **Open schema gap.** `compliance_logs` is in the Drizzle schema and snapshots. It needs a forward SQL migration and clean-install and upgrade verification. [Live security verification](ROLLOUT_CHECKLIST.md#p3-01-live-security-verification)

## Owner decisions and actions

- **Registry and deployment gate.** Choose GHCR or Artifact Registry, align the [deploy workflow](../../.github/workflows/deploy.yml) and Kubernetes image references, and verify deployed web and worker image digests. Update `ci_gate` from its current `--event push` filter to require successful manual CI evidence for the exact release SHA before deploying.
- **Phase 6.** New feature work is paused until the owner approves scope. [Phase 6 plan](PLAN.md#phase-6-new-features)
- **Vercel cron tier.** Confirm Hobby with the once-daily schedules or Pro if the intended cadence requires it. Verify timing limits before changing the schedules. [Schedule configuration](ROLLOUT_CHECKLIST.md#p1-10-schedule-configuration)
- **Credential rotation.** Identify and rotate any real credentials corresponding to historical values removed in PRs #68 and #71 with the owning teams. Record identifiers, owners and rotation status. [Environment and secret prerequisites](ROLLOUT_CHECKLIST.md#environment-and-secret-parity)

## Non-blocking follow-ups

- Guardrail templates populate edit state with an empty rule ID and submit through the edit path. [#112](https://github.com/Mayank-Radadiya/DevOrbyx/pull/112)
- The `docs.devorbit.com` fallback points to a parked domain returning HTTP 403 when `NEXT_PUBLIC_DOCS_URL` is unset. [#92](https://github.com/Mayank-Radadiya/DevOrbyx/pull/92)
- Webhook delivery logs lack resend and test actions. [#109](https://github.com/Mayank-Radadiya/DevOrbyx/pull/109)
- Run review retains explicit smooth scrolling when the feed is pinned. The deferred SSE assertion is part of the manual pass. [#101](https://github.com/Mayank-Radadiya/DevOrbyx/pull/101)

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

- [ ] Finish the [rollout prerequisites](ROLLOUT_CHECKLIST.md), including live RLS, forward DDL and staging email proof. Complete the P2-16 accessibility and performance pass, record both workflow run links, the screenshot artifact locations and the final SHA, and review the [README](../../README.md) and [root environment example](../../.env.example) against the release configuration.
