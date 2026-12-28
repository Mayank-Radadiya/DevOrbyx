# Authorization rollout checklist for PRs #52–#64

## Database and deployment order

- [ ] **PR #53** Apply `0082_user_display_name.sql`, verify `users.display_name` exists, and deploy the updated worker before the web application sends `preserve_organizations` on self-service purge jobs.
- [ ] **PR #53** Inventory queued and in-flight account purge jobs before enabling the web changes. Jobs queued without `preserve_organizations` retain the earlier purge behavior. Confirm whether each outstanding job should proceed under that policy before releasing it.
- [ ] **PR #53** Review in-flight data exports that completed aggregation on the old worker. Restart any affected export that still needs delivery so it uses the current membership checks.
- [ ] **Migration history** Verify `0076_next_colleen_wing` and its `roi_metrics` objects on upgrade targets. The base journal gives `0076` an earlier timestamp than `0075`, so an incremental upgrade can have missed `0076`.

## Identity, email, and service credentials

- [ ] **PR #54** Set `SSO_VERIFIED_DOMAINS` to a JSON object mapping each operator-verified, lowercase email domain to its organization UUID. Verify browser access over HTTPS, including the IdP callback, so the secure verifier cookie is available.
- [ ] **PR #58** Configure `MAGIC_LINK_SECRET` for the email approval link issuer and verifier. Point `REDIS_URL` on every production web instance at the same reachable Redis store and verify the replay claim is atomic across instances.
- [ ] **PRs #59, #60, #63, #64** Configure `CRON_SECRET` explicitly in the web application and scheduler. Configure matching `INTERNAL_API_SECRET` values in the web application and trusted workers, including approval email and webhook callers. Verify the scheduler and worker calls reach their intended endpoints with those credentials.
- [ ] **PR #60** Configure `RESEND_WEBHOOK_SECRET`, `RESEND_API_KEY`, and a separate `INBOUND_EMAIL_TOKEN_SECRET` for inbound mail.
- [ ] **PR #60** In staging, retrieve a delivered email through the Resend Receiving API and confirm the response exposes a provider-supplied `authentication` object with `spf`, `dkim`, and `dmarc` all set to `pass` for an authenticated sender. Confirm missing or failed verdicts block intake.
- [ ] **PR #60** Provision an authenticated server-side issuer before enabling inbound email intake. Have the issuer verify the user's email and contributor access in the intended organization, and sign short-lived `[devorbit-intake:<claims>.<sig>]` subject tokens that bind the `intake:create` action to that user, email, and organization. Keep the signing secret server-side and verify that missing, invalid, or expired tokens block intake.
- [ ] **PR #62** Arrange GitHub OAuth re-consent for existing users who will link or provision installations so their tokens carry `read:org`.

## Integration data and release verification

- [ ] **PRs #56, #62** Audit existing GitHub installation bindings before release. Resolve ambiguous bindings so each installation maps to one organization and each organization maps to at most one installation. Verify repository `is_private` flags against GitHub, including public discovery entries.
- [ ] **PR #62** Reconcile existing duplicate Slack workspace rows and verify the retained row belongs to the intended organization.
- [ ] **PRs #52, #55, #57, #61, #63** Verify the directory provisioning, budget, repo and issue, metrics and provenance, and approval flows during release verification. Exercise the existing UI callers with the roles and organizations those flows support.
- [ ] **PRs #52–#64** Record any UI caller breakage exposed by the new API checks in `docs/agent/STATE.md` for Phase 4/5. Keep the backend authorization checks enforced.
