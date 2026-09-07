# `.devorbit.yml` Configuration Reference

The `.devorbit.yml` file is the version-controlled source of truth for repository-level
agent guardrails: which paths are off-limits, how much a single run may change, which
verification commands must pass, which style guides to inject, and which model to use.
Check it into the **root of your repository** alongside your code.

Companion schema spec: [`../configuration.md`](../configuration.md).
Source of truth for validation: `devorbitConfigSchema` in `@devorbyx/shared-types`
(`packages/shared-types/src/config.ts`) and `DevOrbitConfig` in
`apps/api/app/schemas/config.py`. If this page and the code ever disagree, the code wins —
file a docs bug.

## Location and fallback

- Place the file at `<repo-root>/.devorbit.yml` (preferred) or `<repo-root>/.devorbit.yaml`
  (accepted fallback). No other location is read.
- If the file is **missing, empty, or contains only comments**, the agent falls back to
  safe system defaults (see [Defaults](#defaults-when-keys-are-missing)).
- A file with only some sections is valid — every key is optional and missing sections
  fall back independently.
- Unknown or misspelled keys are **rejected** (strict schema, `.strict()` /
  `extra="forbid"`), at the root and inside nested objects. The run fails closed with a
  validation error pointing at the offending key.

## Full example (copy-pasteable)

```yaml
# parity-example — full .devorbit.yml. Must validate against devorbitConfigSchema
# without errors. Keep in sync with packages/shared-types/src/config.ts.

# Glob patterns the agent must NEVER modify or delete.
# Plans or diffs touching these are auto-rejected at Gate A / Gate B.
no_go_zones:
  - "packages/db/migrations/*"
  - ".env*"
  - "infra/vault/**"
  - "apps/api/app/core/security.py"

# Operational limits for a single autonomous run.
blast_radius:
  max_files: 10
  max_lines: 500

# Verification commands run in the sandbox before a PR is proposed.
testing:
  test_command: "bun test"
  lint_command: "bun run lint"

# Repo-relative style guides injected into planning context.
style_guide_paths:
  - "docs/styleguide.md"
  - "docs/architecture-rules.md"

# Model override for this repo. Omit entirely to inherit the system default.
model:
  provider: "anthropic"
  name: "claude-3-5-sonnet"
```

## Property definitions

### `no_go_zones`

| Aspect        | Value                      |
| :------------ | :------------------------- |
| Type          | `string[]` (glob patterns) |
| Required      | No                         |
| Default       | `[]`                       |
| Null behavior | `null` → `[]`              |

Paths or patterns the agent is strictly forbidden from modifying or deleting. Supports
`*` (single segment) and `**` (recursive) globs, matched with Python `fnmatch`
semantics at Gate A (plan check) and Gate B (actual-diff check).

```yaml
no_go_zones:
  - "packages/db/migrations/*"
  - "infra/**"
  - "*.pem"
  - ".github/workflows/**"
```

### `blast_radius`

| Aspect        | Value                               |
| :------------ | :---------------------------------- |
| Type          | `object`                            |
| Required      | No                                  |
| Default       | `{ max_files: 10, max_lines: 500 }` |
| Null behavior | `null` → defaults                   |

Maximum change volume for a single run. Exceeding either limit pauses the run for
human review.

| Field       | Type            | Required | Default | Description                                                  |
| :---------- | :-------------- | :------- | :------ | :----------------------------------------------------------- |
| `max_files` | `integer` (≥ 1) | No       | `10`    | Max files created or modified in one run.                    |
| `max_lines` | `integer` (≥ 1) | No       | `500`   | Max total line diff (added + modified + deleted) in one run. |

```yaml
blast_radius:
  max_files: 15
  max_lines: 750
```

Floats, strings, zero, and negatives are rejected. Unknown nested keys are rejected.

### `testing`

| Aspect        | Value         |
| :------------ | :------------ |
| Type          | `object`      |
| Required      | No            |
| Default       | `{}`          |
| Null behavior | `null` → `{}` |

Verification commands executed in the isolated sandbox before a PR is proposed.

| Field          | Type     | Required | Default     | Description                                                       |
| :------------- | :------- | :------- | :---------- | :---------------------------------------------------------------- |
| `test_command` | `string` | No       | `undefined` | Test runner, e.g. `bun test`, `npm test`, `pytest`, `cargo test`. |
| `lint_command` | `string` | No       | `undefined` | Linter, e.g. `bun run lint`, `eslint .`, `ruff check .`.          |

```yaml
testing:
  test_command: "bun test"
  lint_command: "bun run lint"
```

Omit a command (or the whole block) when the repo has no such step — do not put a
placeholder like `"echo skip"`.

### `style_guide_paths`

| Aspect        | Value                            |
| :------------ | :------------------------------- |
| Type          | `string[]` (repo-relative paths) |
| Required      | No                               |
| Default       | `[]`                             |
| Null behavior | `null` → `[]`                    |

Markdown or plain-text guides ingested during planning so the agent follows team
conventions. Paths are relative to the repo root. See
[Best practices](#best-practices-for-style-guides) for what to put in them.

```yaml
style_guide_paths:
  - "docs/CODE_STYLE.md"
  - ".agents/conventions.md"
```

### `model`

| Aspect        | Value                                                 |
| :------------ | :---------------------------------------------------- |
| Type          | `object`                                              |
| Required      | No                                                    |
| Default       | Omitted → system / organization default model         |
| Null behavior | `null` → defaults (`anthropic` / `claude-3-5-sonnet`) |

Overrides the model used for planning and execution in this repo.

| Field      | Type     | Required | Default | Description                                                       |
| :--------- | :------- | :------- | :------ | :---------------------------------------------------------------- |
| `provider` | `string` | Yes      | N/A     | Provider, e.g. `anthropic`, `openai`, `google`. Non-empty.        |
| `name`     | `string` | Yes      | N/A     | Model id, e.g. `claude-3-5-sonnet`, `gpt-4o`, `gemini-2.0-flash`. |

```yaml
model:
  provider: "anthropic"
  name: "claude-3-7-sonnet"
```

Supplying `model:` with a missing or empty `provider`/`name` is rejected. To use the
platform default, omit the `model` block entirely rather than leaving empty strings.

### `auto_request_clarification`

| Aspect        | Value            |
| :------------ | :--------------- |
| Type          | `boolean`        |
| Required      | No               |
| Default       | `false`          |
| Null behavior | `null` → `false` |

Controls whether the system automatically posts a polite clarification comment on GitHub issues when the AI triage flags the issue as low-quality (e.g. missing reproduction steps, vague descriptions, or missing error logs). This feature never closes issues and strictly requires explicit opt-in.

```yaml
auto_request_clarification: true
```

### Defaults when keys are missing

| Key                          | Default                             |
| :--------------------------- | :---------------------------------- |
| `no_go_zones`                | `[]`                                |
| `blast_radius`               | `{ max_files: 10, max_lines: 500 }` |
| `testing`                    | `{}`                                |
| `style_guide_paths`          | `[]`                                |
| `model`                      | Omitted (inherits system default)   |
| `auto_request_clarification` | `false`                             |

Explicit `null` for any section behaves like omitting it.

### Keys that do not exist

The schema has no `version`, no top-level `build_command`, no `ignore_paths`, no
`gates` flags, and no `agent.*` block. Approval behavior (Gate A plan check, Gate B
diff check) is enforced unconditionally from `no_go_zones` + `blast_radius` — there
are no per-repo booleans to toggle it. Adding any of these keys fails validation;
use `style_guide_paths` + `testing` to steer behavior instead.

## Monorepo workspaces

`test_command` and `lint_command` are single shell strings run from the repo root, so
scope them to the target workspace:

```yaml
# npm workspaces: scope via --filter / --workspace
testing:
  test_command: "npm run test --filter=api"
  lint_command: "npm run lint --workspace=web"

# or step into the package explicitly
testing:
  test_command: "cd packages/core && npm test"
  lint_command: "cd packages/core && npm run lint"
```

Tips:

- Prefer the workspace-native filter (`--filter`, `--workspace`, `turbo run test
--filter=...`) over `cd` — filters respect the dependency graph.
- Quote globs so YAML/the shell pass them through intact.
- Keep commands non-interactive and non-watch (`test`, never `test --watch`); the
  sandbox has no TTY.
- One command per field — join sequential steps with `&&`, e.g.
  `"cd packages/api && ruff check . && pytest"`.

## Security: never put secrets here

> ⚠️ **WARNING — no secrets in `.devorbit.yml`.** This file is checked into git and
> readable by every agent run. Never place API keys, tokens, private keys, passwords,
> or any other credentials in it — not even "temporarily". A leaked key in git history
> cannot be un-leaked by deleting it later.

Manage credentials through the Vault / Bring Your Own Key flow instead:

- Secrets architecture and storage matrix: [`../SECRETS_MANAGEMENT.md`](../SECRETS_MANAGEMENT.md)
- Customer BYOK keys live in Vault at `secret/devorbyx/byok/{org_id}/{provider}` —
  referenced by the platform, never pasted into config files.
- Local development overrides belong in git-ignored `.env.local`, never in YAML.

`no_go_zones` SHOULD include your secret-bearing paths (`".env*"`, `"*.pem"`,
`"infra/vault/**"`) so agents cannot touch them — see the full example above.

## Best practices for style guides

`style_guide_paths` files are the steering wheel — there is no `agent.role` /
`agent.context` prompt field, so write the guidance as short markdown docs and list
them here:

- **One concern per file** (`CODE_STYLE.md`, `ARCHITECTURE.md`) rather than one
  sprawling wiki page. Anything over ~100 lines stops being read carefully.
- **State rules as imperatives with an example**, e.g. "Always use functional React
  components with hooks — no class components" followed by a 5-line snippet.
- **Say what to avoid**, not just what to prefer: banned patterns, legacy dirs
  (paired with `no_go_zones`), deprecated helpers and their replacements.
- **Reference, don't duplicate**: link to the canonical doc for deep topics instead
  of pasting it; stale copies drift.
- **Keep paths valid** — a listed file that doesn't exist in the repo silently gives
  you no guidance. Rename the file and the YAML entry together.

Example `docs/CODE_STYLE.md`:

```markdown
# Code style

- Always use functional React components with hooks. No class components.
- Prefer `async/await` over raw promise chains.
- Name test files `<unit>.test.ts` next to the unit under test.
```
