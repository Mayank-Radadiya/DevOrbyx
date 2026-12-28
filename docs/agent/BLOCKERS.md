# Blockers & owner decisions

Items requiring owner input before executing the dependent tasks:

1. **Hardcoded prod-labelled secrets in `infra/scripts/init-vault.sh` & `sync-production-secrets.sh` (blocks `P0-08`):** Both files contain hardcoded live-looking strings (`STRIPE_SECRET_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GITHUB_APP_PRIVATE_KEY`, `SLACK_SIGNING_SECRET`, `AUTH_SECRET`, `JWT_SECRET`, `ENCRYPTION_KEY`, etc.). They appear synthetic (`StrictVerificationKey98765`, `devorbit10LaunchSafeRsaKey`, sequential hex), but please confirm none are real and none were ever seeded into production Vault. If any are real, rotate them first.
2. **E2B sandbox provider (`P1-09`):** `e2b_provider.py` imports an `e2b` package that is not in `apps/api/pyproject.toml` or `uv.lock`. Should we install it as an optional dependency extra, or disable E2B explicitly behind a flag until needed?
3. **Cron scheduling (`P1-10`):** `vercel.json` has no cron entries for `/api/cron/preview-cleanup` and `/api/cron/negotiation-sweep`. Should we configure Vercel Crons in `vercel.json`, or are they invoked by an external scheduler (e.g., Temporal / GitHub Actions)?
4. **Brand naming drift (`P3-03`):** Some files use `DevOrbyx` (nav/repo) and others use `DevOrbit` (`layout.tsx`, `apps/docs`, `packages/cli` binary `devorbit`). Confirm the canonical product name (and whether to keep the `devorbit` CLI binary name for compatibility).
5. **Nonmember claimer visibility on `/track/[runId]` (`P1-01`):** For public issue claimers who are not org members, should `/track/[runId]` be strictly read-only status/PR progress (stripping prompts, chunks, raw responses, and hiding steer buttons), or should claimers get a scoped steer permission?
6. **New features (Phase 6):** "New features I want" in `ORCA_PROMPT.md` is empty. Let us know if you want any new features included, or if v2.0.0 focuses on stabilize + restore + redesign + harden.
7. **Vercel preview failure on PR #51:** Vercel deployment failed (likely same `bun.lock` drift, or project env/config). We cannot read Vercel build logs via `gh` CLI — please check if it's purely the lockfile error or something else.
8. **Untracked `devorbyx-agent-kit/` folder:** Confirm if it is safe to delete now that its contents are installed and committed on `v2.0.0`.
9. **Live CI / integration secrets:** Once `P0-02` fixes `bun.lock`, let us know if any GitHub Actions secrets need to be added for E2E/integration tests (we'll keep dummy values for build-only vars).
