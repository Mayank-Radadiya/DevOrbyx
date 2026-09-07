# Epic 4 Audit & Completion — GitHub App Integration (Tasks 43–52)

Two-axis review (Standards + Spec, parallel sub-agents) against HEAD `99fdf48`
(no single base commit; Epic 4 landed across scattered commits). All gaps below
verified in code before fixing, in dependency order 43 → {44,45} → 46 → {47,48} → 49 → {50,51,52}.

## Task table

| Task  | Title                            | Starting state                                  | Ending state    | What changed                                                                                                               |
| ----- | -------------------------------- | ----------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 43    | App registration                 | Done, 1 doc gap                                 | Done            | `docs/github-app-setup.md` Step 2.7: App ID, slug, install-URL pattern + state semantics recorded                          |
| 44/45 | Install callback + Connect entry | Done, secure                                    | Done, no change | Verified Maintainer+ state check (`callback/route.ts:78-84`), marketplace fallback, IDOR tests (403 no-member/contributor) |
| 46    | Octokit factory                  | Done                                            | Done, no change | Verified token cache w/ 60s skew; `octokitClientCache` unbounded noted as future concern only                              |
| 47    | Repo listing/activation API      | Partial: cross-org steal, `.limit(1000)` leak   | Done            | POST rejects foreign `github_repo_id` with 409 before upsert; available query drops `.limit(1000)`                         |
| 48    | Connection UI                    | Partial: wrong scope copy                       | Done            | `REQUIRED_PERMISSIONS` Contents now reads Read & Write, matching `contents:write`                                          |
| 49    | Webhook receiver                 | Done                                            | Done, no change | Verified `timingSafeEqual`, fast-ack (`after()`), signed-payload 200/401 tests                                             |
| 50    | Push handler                     | Bug: default-branch sync before ref check       | Done            | Branch filter moved before sync; non-default pushes never mutate `defaultBranch`; redelivery test added                    |
| 51    | Issues handler                   | Done                                            | Done, no change | Verified `(repo_id, github_issue_number)` upsert + triage only on genuinely-new `opened`                                   |
| 52    | Installation handler             | Partial: re-activate reset, unscoped deactivate | Done            | Deleted-flow scoped to `is_active=true`; added-flow skips cross-org + already-active rows; 3 tests added                   |

Deliberate deviation: `GET /api/orgs/:orgId/repos` stays viewer-gated (read-only,
needed by member-visible Task 48 page) vs spec Maintainer+. Documented, not fixed.
Task.md left unmarked for human review.

## Security Findings

1. **State-param org-ownership (44/45): PASS, no fix needed.** Callback verifies
   session user's membership is Maintainer+ on the `state` org before writing
   `github_installation_id`; attacker pointing own install at foreign org gets 403.
   Covered by IDOR tests (no-membership, contributor).
2. **Webhook signature comparison (49): PASS, no fix needed.** `crypto.timingSafeEqual`
   over HMAC-SHA256 buffers; wrong/missing/tampered signatures → 401. Tests do the
   1-character-tamper check against real HMACs.
3. **App scopes (43): PASS.** Exactly contents:write, issues:write,
   pull_requests:write, metadata:read. No private key / webhook secret in repo —
   env-only at runtime, mock PEMs in tests, `.env.test` gitignored. Fixed the UI
   copy that understated Contents as read-only.

## Idempotency (actually tested, payload redelivered)

- T50: same push payload twice → same deterministic Temporal workflowId,
  second delivery `AlreadyStarted`, single re-index.
- T51: same `opened` payload twice → single upsert row, triage enqueued once
  (genuinely-new gate); `edited` never re-triggers triage.
- T52: `added` redelivered → row stays `ready`, no reset; `deleted` redelivered →
  zero additional cleanup jobs (active-scoped update).

## End-to-end flow

`epic-4-e2e.test.ts` lifecycle passes: install → connect → activate →
push (re-index enqueued) → issue opened (upsert + triage, redelivery clean) →
teardown (all repos deactivated + cleanup) → single-repo deactivate.
Full Epic-4 suite: **147 pass / 0 fail** (11 files); `tsc --noEmit` clean.
