# Blockers & owner decisions

Items still awaiting owner confirmation (Phase 3 work proceeds on unblocked tasks):

1. **Secrets in `infra/scripts/init-vault.sh` & `sync-production-secrets.sh`:** Owner response kept placeholder text (`[all fake and never used in production / real ones are rotated]`). Proceeding with `P0-09` to remove all hardcoded literals and make scripts require env vars (exit non-zero if missing); please confirm explicitly if any real key still needs rotation.
2. **Vercel plan for `vercel.json` crons (`P1-10`):** Owner response kept `[Hobby / Pro]`. Please confirm Hobby vs Pro before we pick cron cadence (Hobby restricts crons to once per day; Pro allows frequent schedules). `CRON_SECRET` will be required regardless.
3. **Vercel preview failure text on PR #51:** Owner response kept `[paste it]`. Paste the build error log if you want us to investigate Vercel-specific build issues alongside `P0-10`.
4. **Live CI / integration secrets:** Once `P0-01` unlocks all separate CI jobs, let us know if any GitHub Actions secrets are needed for E2E/integration tests.
5. **Phase 6 (new features):** Revisit with owner after Phase 5 completes.
