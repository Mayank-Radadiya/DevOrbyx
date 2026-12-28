# Blockers

Items requiring owner input or rotation:

1. **Confirm synthetic prod secrets in `infra/scripts/init-vault.sh` and `infra/scripts/sync-production-secrets.sh`:** Both committed scripts contain hardcoded "live-looking" placeholder values (`STRIPE_SECRET_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GITHUB_APP_PRIVATE_KEY`, `SLACK_SIGNING_SECRET`, `S3_SECRET_ACCESS_KEY`, `AUTH_SECRET`, `JWT_SECRET`, `ENCRYPTION_KEY`, etc.). They look synthetic (`StrictVerificationKey98765`, `devorbit10LaunchSafeRsaKey`, sequential hex), but please confirm none are real and none were ever seeded into production Vault. We should replace them with required env vars / placeholders in a P0 PR.
2. **Baseline CI failure on `main`:** `bun install --frozen-lockfile` fails because `bun.lock` is out of sync with `package.json` (run `52283419711`). Will be captured in the Phase 0 CI baseline PR and fixed as P0 in Phase 3 after plan approval.
3. **Uncommitted `devorbyx-agent-kit/` folder:** Left untracked at repo root after copying its files to their proper locations. Confirm if it can be deleted.
