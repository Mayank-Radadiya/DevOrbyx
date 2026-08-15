# Task 11 — Configure LiteLLM Proxy with Multiple Providers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deploy the LiteLLM proxy as a localized Docker service to abstract away specific LLM provider APIs, proving that multi-model routing (Anthropic Claude and Google Gemini) works smoothly before introducing mandatory governance pre-hooks.

**Architecture:** A containerized LiteLLM proxy service running in Docker Compose on port 4000, connected to the `devorbyx` bridge network. The proxy reads model routing rules dynamically from `infra/litellm_config.yaml`, injecting API keys from container environment variables without hardcoded secrets.

**Tech Stack:** Docker Compose, LiteLLM official image (`ghcr.io/berriai/litellm`), YAML configuration, Bash verification scripts, Turborepo.

**Spec:** Task 11 in `task/Task.md` and Task Brief.

## Global Constraints

- No hardcoded API keys or secrets in version-controlled config files (use `os.environ/*`).
- Docker Compose service definition must adhere to existing DevOrbyx network and healthcheck conventions.
- Local developer machine offline / missing key states must fail gracefully with descriptive 400/401 messages, never crashing the proxy container.

---

### Task 1: Create LiteLLM Configuration File

**Files:**

- Create: `infra/litellm_config.yaml`

**Interfaces:**

- Produces: LiteLLM model routing definitions for `claude-3-5-sonnet-20240620`, `gemini-1.5-pro`, and `gpt-4o`.

- [ ] **Step 1: Write `infra/litellm_config.yaml`**
- [ ] **Step 2: Verify YAML syntax and secret references**

---

### Task 2: Update Docker Compose Infrastructure

**Files:**

- Modify: `infra/docker-compose.yml`

**Interfaces:**

- Consumes: `infra/litellm_config.yaml`
- Produces: `devorbyx-litellm` Docker container listening on port `4000`

- [ ] **Step 1: Add `litellm` service definition to `infra/docker-compose.yml`**
- [ ] **Step 2: Validate docker compose configuration syntax**

---

### Task 3: Wire Environment Variables Across Monorepo

**Files:**

- Modify: `.env.example`
- Modify: `apps/api/.env.example`
- Modify: `infra/doppler/dev.env`

- [ ] **Step 1: Update root `.env.example` and service `.env.example` templates**
- [ ] **Step 2: Verify synchronization with `packages/configs/src/env.ts`**

---

### Task 4: Create Verification Script & Monorepo Command

**Files:**

- Create: `infra/scripts/verify-litellm.sh`
- Modify: `package.json`

- [ ] **Step 1: Create executable test script `infra/scripts/verify-litellm.sh`**
- [ ] **Step 2: Add `"litellm:verify"` script in `package.json`**

---

### Task 5: Documentation & Task Tracking

**Files:**

- Modify: `README.md`
- Modify: `infra/README.md`
- Modify: `task/Task.md`

- [ ] **Step 1: Update main and infra README files with LiteLLM proxy details & curl commands**
- [ ] **Step 2: Update `task/Task.md` marking Task 11 as complete**
