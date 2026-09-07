# Repository Configuration (`.devorbit.yml`)

> User-facing reference guide: [`configuration/reference.md`](configuration/reference.md).

The `.devorbit.yml` file serves as the authoritative, version-controlled source of truth for repository-level guardrails, execution constraints, testing commands, and model overrides in DevOrbit. By checking `.devorbit.yml` into the root of your repository, teams configure autonomous agent behavior directly alongside their codebase.

---

## Example Configuration

Place a `.devorbit.yml` file at the root of your repository:

```yaml
# ==============================================================================
# DevOrbit Repository Guardrails & Configuration
# ==============================================================================

# List of glob patterns defining paths the agent must NEVER modify or delete
no_go_zones:
  - "packages/db/migrations/*"
  - ".env*"
  - "infra/vault/**"
  - "apps/api/app/core/security.py"

# Operational boundary limits for a single autonomous run
blast_radius:
  max_files: 10
  max_lines: 500

# Automated verification and lint commands executed in sandboxes
testing:
  test_command: "bun test"
  lint_command: "bun run lint"

# Paths to markdown or text style guides used for context injection
style_guide_paths:
  - "docs/styleguide.md"
  - "docs/architecture-rules.md"

# LLM provider and model name override for autonomous runs (optional)
model:
  provider: "anthropic"
  name: "claude-3-7-sonnet"
```

---

## Schema Specification

### 1. `no_go_zones`

- **Type**: `string[]` (Array of glob patterns)
- **Required**: No
- **Default**: `[]`
- **Description**: Defines directory paths or file patterns that autonomous agents are strictly forbidden from modifying or deleting. If an agent's execution plan or file edits touch any path matching these patterns, the run is immediately rejected or blocked at Gate A / Gate B.
- **Example**:
  ```yaml
  no_go_zones:
    - "packages/db/migrations/*"
    - "infra/**"
    - "*.pem"
    - ".github/workflows/**"
  ```

---

### 2. `blast_radius`

- **Type**: `object`
- **Required**: No
- **Default**: `{ max_files: 10, max_lines: 500 }`
- **Description**: Sets the maximum operational blast radius for a single autonomous task. If the agent's proposed plan or diff exceeds either limit, the run is paused for human review.

#### Properties

| Field       | Type                 | Required | Default | Description                                                                     |
| :---------- | :------------------- | :------- | :------ | :------------------------------------------------------------------------------ |
| `max_files` | `integer` (positive) | No       | `10`    | Maximum number of files permitted to be created or modified in a single run.    |
| `max_lines` | `integer` (positive) | No       | `500`   | Maximum total line diff (added + modified + deleted) permitted in a single run. |

#### Example

```yaml
blast_radius:
  max_files: 15
  max_lines: 750
```

---

### 3. `testing`

- **Type**: `object`
- **Required**: No
- **Default**: `{}`
- **Description**: Specifies verification commands executed within isolated execution sandboxes to evaluate code changes before opening a pull request.

#### Properties

| Field          | Type     | Required | Default     | Description                                                                                          |
| :------------- | :------- | :------- | :---------- | :--------------------------------------------------------------------------------------------------- |
| `test_command` | `string` | No       | `undefined` | Shell command to run automated unit or integration tests (e.g., `bun test`, `pytest`, `cargo test`). |
| `lint_command` | `string` | No       | `undefined` | Shell command to run static analysis and linting (e.g., `bun run lint`, `eslint .`, `ruff check .`). |

#### Example

```yaml
testing:
  test_command: "bun test"
  lint_command: "bun run lint"
```

---

### 4. `style_guide_paths`

- **Type**: `string[]` (Array of file paths)
- **Required**: No
- **Default**: `[]`
- **Description**: Repository-relative paths to markdown or plain-text style guides. DevOrbit automatically ingests these documents to instruct agents on team coding standards, architecture conventions, and naming rules.
- **Example**:
  ```yaml
  style_guide_paths:
    - "docs/CODE_STYLE.md"
    - ".agents/conventions.md"
  ```

---

### 5. `model`

- **Type**: `object`
- **Required**: No (Optional)
- **Default**: `undefined` (Inherits system / organization default model)
- **Description**: Overrides the AI model used during planning and execution for this repository.

#### Properties

| Field      | Type     | Required | Default | Description                                                                          |
| :--------- | :------- | :------- | :------ | :----------------------------------------------------------------------------------- |
| `provider` | `string` | Yes      | N/A     | AI provider name (e.g., `anthropic`, `openai`, `google`).                            |
| `name`     | `string` | Yes      | N/A     | Specific model identifier (e.g., `claude-3-7-sonnet`, `gpt-4o`, `gemini-2.0-flash`). |

#### Example

```yaml
model:
  provider: "anthropic"
  name: "claude-3-7-sonnet"
```

---

### 6. `auto_request_clarification`

- **Type**: `boolean`
- **Required**: No
- **Default**: `false`
- **Description**: Opt-in flag to automatically post a polite clarification comment on GitHub issues when the AI triage scores the issue as low-quality (e.g., missing reproduction steps, vague description, or missing error logs). The issue remains open and is never auto-closed.
- **Example**:
  ```yaml
  auto_request_clarification: true
  ```

---

## Validation & Governance Rules

1. **Strict Key Checking**: The schema enforces strict validation (`.strict()`). Unrecognized or misspelled keys at the root or within nested objects are immediately rejected during parsing.
2. **Graceful Defaults & Partial Configs**: An entirely empty `.devorbit.yml` file (or a file with missing sections) is valid and falls back to safe system defaults:
   - `no_go_zones`: `[]`
   - `blast_radius`: `{ max_files: 10, max_lines: 500 }`
   - `testing`: `{}`
   - `style_guide_paths`: `[]`
   - `model`: `undefined`
   - `auto_request_clarification`: `false`
3. **Type Safety**: TypeScript definitions and runtime Zod validation schemas are exported from `@devorbyx/shared-types`:
   ```typescript
   import { devorbitConfigSchema, type DevOrbitConfig } from "@devorbyx/shared-types";

   const config: DevOrbitConfig = devorbitConfigSchema.parse(rawYamlObject);
   ```
