# Design Specification: Task 17 — Secure DevOrbit Repository

## 1. Understanding Summary

- **What is being built**:
  - Supply chain security automation via `.github/dependabot.yml` targeting all workspace manifests across npm, pip, and github-actions ecosystems.
  - Review governance configuration via `.github/CODEOWNERS` pointing to `@Mayank-Radadiya`.
  - Concrete step-by-step branch protection guide for the `main` branch in GitHub UI.
- **Why it exists**: To ensure DevOrbit's supply chain is actively maintained and protected against vulnerabilities, code reviews are enforced, and history is immutable before handling external code.
- **Target Audience**: Core maintainers and contributors.
- **Key Constraints**: Explicit target directories for each monorepo package, grouped PRs to reduce noise, weekly updates, exact CI check names.
- **Explicit Non-goals**: CodeQL / SAST agents or application sandbox runtime security (handled in separate tasks).

## 2. Assumptions

1. `@Mayank-Radadiya` is the primary repository owner and code reviewer.
2. Updates run weekly on Mondays at 06:00 UTC.
3. CI status check to require on GitHub is `Lint, Typecheck & Test`.
4. Monorepo contains npm manifests (root, `apps/web`, `services/sse-relay`, `packages/shared-types`, `packages/contracts`, `packages/configs`, `packages/db`), pip manifest (`apps/api`), and actions (`/`).

## 3. Decision Log

| Decision                                         | Alternatives Considered           | Rationale                                                                                   |
| :----------------------------------------------- | :-------------------------------- | :------------------------------------------------------------------------------------------ |
| **Monorepo Target Mapping with PR Grouping**     | Flat/ungrouped entries            | Prevents notification flood across 8 targets while maintaining total supply-chain coverage. |
| **Weekly Schedule on Mondays**                   | Daily schedule / Monthly schedule | Balances timely updates with developer productivity.                                        |
| **Wildcard CODEOWNER (`* @Mayank-Radadiya`)**    | Granular package assignments      | Currently single maintainer; ensures 100% review coverage on all PRs.                       |
| **Centralized in `.github/`**                    | Root `CODEOWNERS`                 | Maintains clean repository root.                                                            |
| **Exact Status Check: `Lint, Typecheck & Test`** | Generic status checks             | Matches exact name defined in `.github/workflows/ci.yml`.                                   |

## 4. Final Design Specification

### 4.1 `.github/dependabot.yml`

```yaml
version: 2
updates:
  # GitHub Actions Workflows
  - package-ecosystem: "github-actions"
    directory: "/"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "06:00"
      timezone: "Etc/UTC"
    commit-message:
      prefix: "chore(deps-actions)"
    groups:
      github-actions:
        patterns:
          - "*"

  # Root Monorepo Node Dependencies
  - package-ecosystem: "npm"
    directory: "/"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "06:00"
      timezone: "Etc/UTC"
    commit-message:
      prefix: "chore(deps)"
    groups:
      dependencies:
        patterns:
          - "*"

  # Web App (Next.js)
  - package-ecosystem: "npm"
    directory: "/apps/web"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "06:00"
      timezone: "Etc/UTC"
    commit-message:
      prefix: "chore(deps-web)"
    groups:
      dependencies:
        patterns:
          - "*"

  # Python API (FastAPI / uv / pip)
  - package-ecosystem: "pip"
    directory: "/apps/api"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "06:00"
      timezone: "Etc/UTC"
    commit-message:
      prefix: "chore(deps-api)"
    groups:
      dependencies:
        patterns:
          - "*"

  # SSE Relay Service
  - package-ecosystem: "npm"
    directory: "/services/sse-relay"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "06:00"
      timezone: "Etc/UTC"
    commit-message:
      prefix: "chore(deps-sse)"
    groups:
      dependencies:
        patterns:
          - "*"

  # Packages: Shared Types
  - package-ecosystem: "npm"
    directory: "/packages/shared-types"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "06:00"
      timezone: "Etc/UTC"
    commit-message:
      prefix: "chore(deps-types)"
    groups:
      dependencies:
        patterns:
          - "*"

  # Packages: Contracts
  - package-ecosystem: "npm"
    directory: "/packages/contracts"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "06:00"
      timezone: "Etc/UTC"
    commit-message:
      prefix: "chore(deps-contracts)"
    groups:
      dependencies:
        patterns:
          - "*"

  # Packages: Configs
  - package-ecosystem: "npm"
    directory: "/packages/configs"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "06:00"
      timezone: "Etc/UTC"
    commit-message:
      prefix: "chore(deps-configs)"
    groups:
      dependencies:
        patterns:
          - "*"

  # Packages: DB
  - package-ecosystem: "npm"
    directory: "/packages/db"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "06:00"
      timezone: "Etc/UTC"
    commit-message:
      prefix: "chore(deps-db)"
    groups:
      dependencies:
        patterns:
          - "*"
```

### 4.2 `.github/CODEOWNERS`

```plaintext
# DevOrbit Code Owners
# https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners

# Default owner for all files across the monorepo
* @Mayank-Radadiya
```

### 4.3 Branch Protection UI Guide (for `main`)

1. Go to repository on GitHub -> **Settings** -> **Branches** (under Code and automation).
2. Click **Add branch protection rule** (or edit rule for `main`).
3. Set **Branch name pattern**: `main`.
4. Check **Require a pull request before merging**:
   - Check **Require approvals** and set count to `1`.
   - Check **Dismiss stale pull request approvals when new commits are pushed**.
5. Check **Require status checks to pass before merging**:
   - Check **Require branches to be up to date before merging**.
   - In the search box, find and select **`Lint, Typecheck & Test`** (the status check from `.github/workflows/ci.yml`).
6. Check **Do not allow bypassing the above settings** (enforces rule for admins too).
7. Ensure **Allow force pushes** is **UNCHECKED** (disabled).
8. Ensure **Allow deletions** is **UNCHECKED** (disabled).
9. Click **Create** / **Save changes**.
