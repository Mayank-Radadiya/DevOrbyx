# Phase 3 pre-release checklist for PRs #52–#74

## Database and deployment order

- [ ] Before deploying, audit GitHub repository ownership against the linked installations and confirm `is_private` against GitHub, including public discovery (PRs #56, #62).
- [ ] Apply the migrations in sequence on the release target after staging verification.
  1. Apply `0082_user_display_name` and verify `users.display_name` (PR #53).
  2. Before applying `0083_github_installation_unique`, audit duplicate non-null `github_installation_id` values, including soft-deleted orgs. Reconcile duplicates and confirm each installation belongs to one organization (PRs #62, #74).
  3. Apply `0084_scim_deactivated_members` before enabling SCIM reactivation (PR #52).
  4. Apply `0085_repair_0076_roi_metrics`. In staging, verify the upgrade and check the `roi_metrics` table, constraints, indexes and existing data. CI has upgrade, replay and data-preserving rollback proof on disposable PostgreSQL 16 (PR #70).
- [ ] Deploy the updated worker before the web application sends `preserve_organizations` on self-service purges. Review queued and in-flight purge jobs without that field and confirm which can proceed. Restart affected exports that aggregated on the old worker so delivery uses the current membership checks (PR #53).
- [ ] Reconcile existing duplicate Slack workspace rows and confirm that the retained installation belongs to the intended org (PR #62).

## Environment and secret parity

- [ ] Configure matching `INTERNAL_API_SECRET` across web, FastAPI and Temporal workers, including approval email, webhook and run operation callers. Confirm intended service-to-service calls succeed (PRs #59, #60, #63, #64, #71).
- [ ] Configure matching `SSE_TOKEN_SECRET` in web and the SSE relay. Configure matching `CRON_SECRET` in web and the scheduler, then verify authorized cron calls.
- [ ] Configure a dedicated `MAGIC_LINK_SECRET` for both issuance and verification. Reissue outstanding approval links after switching keys. Confirm all web replicas reach the same Redis store and replay claims are atomic between replicas (PRs #58, #71).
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
- [ ] Disable Vercel Git auto-deploy hooks in the applicable projects. Promote the hardened workflow files to default branch `main` and confirm pushes there stop firing legacy auto-deploys (PR #67).

## Inbound email

- [ ] Keep intake disabled until Phase 4 P1-12 delivers the authenticated outbound issuer and passes staging delivery and reply verification.
- [ ] Configure `RESEND_WEBHOOK_SECRET`, `RESEND_API_KEY` and dedicated `INBOUND_EMAIL_TOKEN_SECRET` in the intended environments (PR #60).
- [ ] In staging, deliver a message using the real Resend webhook flow and confirm the Resend Receiving API returns a provider-supplied `authentication` object with `spf`, `dkim` and `dmarc` each set to `pass`. Confirm missing or failed verdicts and invalid or expired signed tokens block intake (PR #60).

## Release QA

- [ ] Exercise directory provisioning, budgets, repos and issues, metrics and provenance, and approvals using the intended roles and organizations (PRs #52, #55, #57, #61, #63).
- [ ] Check the Marketplace confirmation page (PR #74) and pre-hydration button and avatar fixes (PR #67) at 375, 768, 1280 and 1440 px in light and dark themes.
- [ ] Track UI caller issues for Phase 4/5 while retaining the authorization checks. The [plan](PLAN.md#phase-45-email-invitation-follow-up) tracks the retired direct-add member flow (PR #54).
