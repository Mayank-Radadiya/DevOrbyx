# DevOrbyx — Code Quality & Pre-Commit Standards Specification (Task 9)

## 1. Overview

DevOrbyx enforces automated linting, formatting, and pre-commit checks across both TypeScript/JavaScript and Python codebases:

- **TypeScript / JavaScript**: ESLint 9 (Flat Config) + Prettier + `eslint-config-prettier`.
- **Python**: Ruff (linting, import sorting, formatting) via `uv`.
- **Git Hooks**: Husky + `lint-staged`.
- **Monorepo Pipeline**: Turborepo (`turbo run lint`).

---

## 2. Shared Configuration Topology

```
packages/configs/
├── package.json
├── src/
│   ├── eslint/
│   │   ├── base.mjs         # Base TS rules + eslint-config-prettier
│   │   └── next.mjs         # Next.js core-web-vitals + React hooks rules
│   └── ...
```

### Workspace ESLint Pattern

Every TypeScript workspace (`apps/web`, `services/sse-relay`, `packages/*`) includes a lightweight `eslint.config.mjs`:

```javascript
import baseConfig from "@devorbyx/configs/eslint/base";
export default [...baseConfig];
```

And in `apps/web`:

```javascript
import nextConfig from "@devorbyx/configs/eslint/next";
export default [...nextConfig];
```

---

## 3. Formatting Standards

### Prettier (`.prettierrc`)

```json
{
  "semi": true,
  "singleQuote": false,
  "tabWidth": 2,
  "trailingComma": "es5",
  "printWidth": 100
}
```

### Ruff (`apps/api/pyproject.toml`)

```toml
[tool.ruff]
line-length = 100
target-version = "py312"

[tool.ruff.lint]
select = ["E", "F", "W", "I", "B"]
ignore = []

[tool.ruff.lint.isort]
known-first-party = ["app"]
```

---

## 4. Pre-Commit Hook Strategy (`lint-staged`)

`.lintstagedrc.json` at root:

```json
{
  "*.{ts,tsx,js,jsx}": ["eslint --fix", "prettier --write"],
  "*.py": [
    "uv run --directory apps/api ruff check --fix",
    "uv run --directory apps/api ruff format"
  ],
  "*.{json,md,yaml,yml}": ["prettier --write"]
}
```

`.husky/pre-commit`:

```bash
#!/usr/bin/env sh
. "$(dirname -- "$0")/_/husky.sh"

bunx lint-staged
```

---

## 5. Decision Log

| Decision                         | Selected Option                                       | Rationale                                                                                  |
| -------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **ESLint Config Format**         | Flat Config (ESLint 9) via `@devorbyx/configs/eslint` | Modern, future-proof, reusable across all monorepo packages without config duplication.    |
| **Formatting Conflict Strategy** | `eslint-config-prettier`                              | Defers all stylistic/formatting rules strictly to Prettier to eliminate rule overlap.      |
| **Python Tooling**               | Ruff via `uv` in `apps/api`                           | Fast execution (<50ms), unified linting and formatting in a single tool.                   |
| **Pre-Commit Enforcement**       | Husky + `lint-staged`                                 | Fast staged-file validation (<2s) preventing regressions before commits reach git history. |
