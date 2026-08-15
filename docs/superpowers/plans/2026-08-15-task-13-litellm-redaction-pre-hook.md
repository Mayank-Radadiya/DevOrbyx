# Task 13 — Build LiteLLM Pre-Hook: Secret/PII Redaction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement mandatory proxy middleware (`infra/litellm_hooks.py`) running inside the LiteLLM container that intercepts every outbound LLM request (completions, prompts, embeddings, multimodal inputs) and applies the redaction scanner from Task 12, ensuring no sensitive credentials or PII ever leak to third-party providers.

**Architecture:** Custom callback class inheriting from `litellm.integrations.custom_logger.CustomLogger` loaded in the LiteLLM proxy. Implements `async_pre_call_hook` to inspect and mutate `messages`, `prompt`, and `input` fields before requests are forwarded to upstream LLM providers. Mounted into Docker container alongside `scanner.py` and registered in `litellm_config.yaml`.

**Tech Stack:** Python 3.12/3.13, LiteLLM Proxy `CustomLogger`, Docker Compose volume mounts, Pytest.

**Spec:** Task 13 in `task/Task.md` and Task Brief.

## Global Constraints

- **Single Enforcement Point**: The hook is the absolute boundary catching all generation and embedding calls.
- **No Raw Logging**: Redaction logs must record that redaction occurred, model/call_type, but NEVER log raw secrets or raw input strings.
- **Safe Handling of Complex Payloads**: Must handle string inputs, list-of-strings inputs, multimodal content blocks (`[{"type": "text", "text": "..."}]`), tool messages, and integer token arrays without crashing or corrupting binary payloads.

---

### Task 1: Create `infra/litellm_hooks.py` Callback Handler

**Files:**

- Create: `infra/litellm_hooks.py`

**Interfaces:**

- Consumes: `redact_sensitive_data(text: str) -> str` from `scanner.py` / `app.security.scanner`
- Produces: `SecretRedactionHook(CustomLogger)` class and exported singleton `proxy_handler_instance` / `redaction_hook`

- [ ] **Step 1: Write `infra/litellm_hooks.py`**
  - Implement `_redact_content_block`, `_redact_messages`, `_redact_prompt`, and `_redact_input` helpers.
  - Implement `async_pre_call_hook(self, user_api_key_dict, cache, data, call_type, **kwargs)`.
  - Add structured logging when redactions occur (excluding raw secret text).
  - Export `proxy_handler_instance` and `redaction_hook`.

- [ ] **Step 2: Add Unit Tests in `apps/api/tests/test_litellm_hooks.py`**
  - Test chat completion string content redaction.
  - Test chat completion multimodal content block array redaction.
  - Test completion prompt (string & array of strings).
  - Test embedding inputs (string & list of strings).
  - Test integer token passthrough.
  - Test log output guarantees zero raw secret leakage.

---

### Task 2: Configure Docker Compose and LiteLLM Configuration

**Files:**

- Modify: `infra/docker-compose.yml`
- Modify: `infra/litellm_config.yaml`

**Interfaces:**

- Consumes: `infra/litellm_hooks.py`, `apps/api/app/security/scanner.py`
- Produces: Mounted `/app/litellm_hooks.py` and `/app/scanner.py`, `callbacks: [litellm_hooks.proxy_handler_instance]`

- [ ] **Step 1: Update `infra/docker-compose.yml`**
  - Add volume mounts for `./litellm_hooks.py:/app/litellm_hooks.py` and `../apps/api/app/security/scanner.py:/app/scanner.py`.

- [ ] **Step 2: Update `infra/litellm_config.yaml`**
  - Add `callbacks: [litellm_hooks.proxy_handler_instance]` under `litellm_settings`.

---

### Task 3: Integration & Egress Testing with Live Container

**Files:**

- Test against running `devorbyx-litellm` Docker container

- [ ] **Step 1: Restart LiteLLM container and verify boot logs**
  - Restart container with `docker compose -f infra/docker-compose.yml up -d --force-recreate litellm`.
  - Verify container health status and check container logs for callback initialization.

- [ ] **Step 2: Run End-to-End Egress Test for Completions**
  - Send POST request to `/chat/completions` containing a dummy GitHub token (`ghp_1234567890abcdefghijklmnopqrstuvwxyz`) and verify redaction.

- [ ] **Step 3: Run End-to-End Egress Test for Embeddings**
  - Send POST request to `/embeddings` containing an email address (`admin@example.com`) and verify redaction.

---

### Task 4: Documentation & Task Tracking

**Files:**

- Modify: `task/Task.md`

- [ ] **Step 1: Mark Task 13 as completed in `task/Task.md`**
- [ ] **Step 2: Run Ruff linting and formatting on changed files**
