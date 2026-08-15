# Task 12 — Build Secret/PII Scanner Module Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create a standalone, reusable Python module (`apps/api/app/security/scanner.py`) that detects and redacts hardcoded secrets and Personally Identifiable Information (PII) from raw text, acting as the core privacy engine for prompt egress across DevOrbyx.

**Architecture:** Pure stateless Python utility module using precompiled regular expressions and Shannon entropy calculation. Replaces secrets with `[REDACTED_SECRET]` and PII with `[REDACTED_PII]`, while explicitly bypassing UUIDs and git SHAs and preserving surrounding code/JSON syntax.

**Tech Stack:** Python 3.12+, `re` module, `math.log2`, `collections.Counter`, Pydantic (for match result dataclasses).

**Spec:** Task 12 in `task/Task.md` and Task Brief.

## Global Constraints

- Pure stateless utility function: no database connections, no network requests, no file I/O.
- Zero credential logging: raw matched secret text must NEVER be printed or logged.
- Performance: precompiled regex with linear complexity, no catastrophic backtracking.

---

### Task 1: Create `app/security` package and Shannon Entropy Logic

**Files:**

- Create: `apps/api/app/security/__init__.py`
- Create: `apps/api/app/security/scanner.py`

**Interfaces:**

- Produces: `calculate_shannon_entropy(data: str) -> float`, `is_safe_non_secret(token: str) -> bool`

- [ ] **Step 1: Write Shannon entropy and safe-token exclusion checks**
- [ ] **Step 2: Verify entropy calculation with known high/low entropy strings**

---

### Task 2: Define Secret and PII Regex Patterns & Assignment Replacer

**Files:**

- Modify: `apps/api/app/security/scanner.py`

**Interfaces:**

- Produces: Compiled regex patterns for AWS, GitHub, Stripe, JWT, PEM, Slack, OpenAI/Anthropic/Gemini keys, and PII (emails, phone numbers, SSNs).

- [ ] **Step 1: Add precompiled regex constants for secrets and PII**
- [ ] **Step 2: Implement key-value assignment matcher to preserve quotes and surrounding syntax**

---

### Task 3: Implement `redact_sensitive_data` and `scan_sensitive_data`

**Files:**

- Modify: `apps/api/app/security/scanner.py`
- Modify: `apps/api/app/security/__init__.py`

**Interfaces:**

- Produces: `redact_sensitive_data(text: str) -> str`, `scan_sensitive_data(text: str) -> list[ScanResult]`

- [ ] **Step 1: Assemble full redaction pipeline in `redact_sensitive_data`**
- [ ] **Step 2: Export public functions in `apps/api/app/security/__init__.py`**

---

### Task 4: Verify Scanner Against Core Test Fixtures

**Files:**

- Test via Python runtime script / CLI

- [ ] **Step 1: Test basic brief string: `Contact admin@example.com or use key ghp_...`**
- [ ] **Step 2: Test false positive edge cases (UUIDs, git commit hashes, hex colors)**
- [ ] **Step 3: Test structured payloads (JSON, YAML, Python assignments)**

---

### Task 5: Documentation & Task Tracking

**Files:**

- Modify: `task/Task.md`

- [ ] **Step 1: Mark Task 12 completed in `task/Task.md`**
- [ ] **Step 2: Run Ruff linting and Prettier checks across monorepo**
