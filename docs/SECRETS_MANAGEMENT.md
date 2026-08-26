# DevOrbyx — Secrets Management Architecture & Guide

> **Standard Operating Procedure for Secrets & Credentials Management**  
> Covers HashiCorp Vault, Doppler, Environment Variable Injection, and Local Development.

---

## 1. Overview & Core Principles

DevOrbyx enforces a **Zero Plaintext Secrets in Code / Database** policy. Sensitive credentials (API keys, private keys, database passwords, session secrets, and customer BYOK LLM tokens) must never be committed to Git repositories or stored in plaintext in the primary PostgreSQL database.

### The Two-Tier Strategy

| Component                            | Technology                                                     | Purpose                                                                                                                               |
| ------------------------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Local Offline Development**        | **HashiCorp Vault Dev Container** (`infra/docker-compose.yml`) | Zero-cloud-dependency local environment with a fully functional KV-v2 secrets engine, web UI (port 8200), and automated seed scripts. |
| **Cloud Teams & CI/CD / Production** | **Doppler** or **Enterprise Vault Cluster**                    | Cloud-native secret synchronization across development, staging, and production environments with fine-grained RBAC and audit logs.   |

---

## 2. Secrets Storage Matrix: Doppler / Vault vs. `.env.local`

To prevent configuration drift and security leaks, every configuration variable has a strict location:

### Stored in Doppler / Vault (`dev`, `staging`, `prod`)

| Variable / Path                            | Purpose                                                          | Environment    |
| ------------------------------------------ | ---------------------------------------------------------------- | -------------- |
| `DATABASE_URL`                             | Production & Staging database connection string with credentials | Staging / Prod |
| `REDIS_URL`                                | Production & Staging Redis connection URL with auth              | Staging / Prod |
| `TEMPORAL_ADDRESS`                         | Production & Staging Temporal cluster address and TLS certs      | Staging / Prod |
| `AUTH_SECRET`                              | Primary cryptographic secret for session signing & CSRF          | All (per-env)  |
| `JWT_SECRET`                               | Secret key for signing internal microservice JWT tokens          | All (per-env)  |
| `ENCRYPTION_KEY`                           | AES-256 GCM key for encrypting data at rest                      | All (per-env)  |
| `GITHUB_APP_PRIVATE_KEY`                   | GitHub App RSA private key (Base64-encoded PEM)                  | All (per-env)  |
| `GITHUB_APP_WEBHOOK_SECRET`                | Secret for HMAC SHA-256 verification of GitHub webhooks          | All (per-env)  |
| `GITHUB_WEBHOOK_SECRET`                    | Secret for HMAC SHA-256 verification of GitHub webhooks (alias)  | All (per-env)  |
| `GITHUB_CLIENT_SECRET`                     | GitHub OAuth app client secret                                   | All (per-env)  |
| `ANTHROPIC_API_KEY`                        | Master platform API key for Claude models                        | All (per-env)  |
| `OPENAI_API_KEY`                           | Master platform API key for GPT models                           | All (per-env)  |
| `GEMINI_API_KEY`                           | Master platform API key for Gemini models                        | All (per-env)  |
| `LITELLM_MASTER_KEY`                       | Master authentication token for LiteLLM proxy                    | Staging / Prod |
| `secret/devorbyx/byok/{org_id}/{provider}` | Customer-supplied API keys (Task 30)                             | Dynamic (All)  |
| `secret/devorbyx/github-app`               | Dedicated GitHub App integration credentials                     | All (per-env)  |

### Stored in `.env.local` (Developer Local Machine ONLY)

`.env.local` is git-ignored and should only contain machine-specific overrides:

| Variable        | Purpose                                    | Example                     |
| --------------- | ------------------------------------------ | --------------------------- |
| `PORT_WEB`      | Override Next.js port if 3000 is occupied  | `PORT_WEB=3001`             |
| `PORT_API`      | Override API server port                   | `PORT_API=4001`             |
| `PORT_AGENT`    | Override Python FastAPI agent port         | `PORT_AGENT=8001`           |
| `DEBUG`         | Enable verbose debugging and stacktraces   | `DEBUG=true`                |
| `VAULT_ADDR`    | Local Vault address                        | `http://127.0.0.1:8200`     |
| `VAULT_TOKEN`   | Local Vault dev root token                 | `devorbyx-vault-root-token` |
| `DOPPLER_TOKEN` | Developer's personal Doppler service token | `dp.st.dev.xxx`             |

---

## 3. Application Runtime Secret Injection

### Next.js App Router (`apps/web`)

Next.js accesses secrets server-side using the `@devorbyx/configs` package and `apps/web/src/lib/secrets.ts`:

```typescript
import { secrets, maskSecret } from "@/lib/secrets";

// Retrieve a single secret (checks Vault -> fallback to process.env)
const apiKey = await secrets.getSecret("ANTHROPIC_API_KEY");

// Retrieve dynamic BYOK secret (Task 30)
const tenantByok = await secrets.getByokSecret("org_123", "anthropic");

// Mask secret for safe UI/logging
console.log(`Using key: ${maskSecret(apiKey)}`);
```

Health & Diagnostic Route:  
Visit `GET http://localhost:3000/api/health/secrets` with the `X-Internal-Secret` header to verify secrets resolution and Vault connectivity without exposing raw credentials. The route returns 401 without a valid header.

### Python FastAPI Agent (`apps/api`)

FastAPI uses Pydantic Settings (`app.core.config.Settings`) and `SecretsManager` (`app.core.secrets.secrets_manager`):

```python
from app.core.secrets import secrets_manager, SecretsManager

# Asynchronously fetch a secret
db_url = await secrets_manager.get_secret("DATABASE_URL")

# Resolve tenant BYOK key
tenant_byok = await secrets_manager.get_byok_key(org_id="sample-org", provider="anthropic")

# Mask secret
safe_str = SecretsManager.mask_secret(tenant_byok.get("api_key"))
```

Health & Diagnostic Route:  
Visit `GET http://localhost:8000/health/secrets` to view connection status, latency, and masked secret keys.

---

## 4. Multi-Tenant BYOK (Bring Your Own Key) Architecture (Task 30)

When customers bring their own LLM API keys:

1. The web application receives the key via an encrypted HTTPS POST request.
2. The key is **NEVER** written to the `byok_keys` PostgreSQL table.
3. The key is written directly to HashiCorp Vault (or Doppler) at:
   `secret/data/devorbyx/byok/{org_id}/{provider}`
4. Only the Vault path reference (`vault_secret_path = "devorbyx/byok/org_123/anthropic"`) is stored in the Postgres `byok_keys` table.
5. At inference execution time, the Agent Worker queries Vault using this path to fetch the key into volatile memory for the duration of the request.

---

## 5. HashiCorp Vault Local Development Workflow

### Starting Vault

Vault is included in `infra/docker-compose.yml`:

```bash
bun run infra:up
```

### Initializing & Seeding Default Secrets

```bash
# Seed dev, staging, prod, byok, and github-app paths
bun run vault:seed

# Verify Vault health and read/write functionality
bun run vault:verify
```

### Accessing the Vault Web UI

- **URL**: `http://localhost:8200`
- **Method**: Token
- **Token**: `devorbyx-vault-root-token`

---

## 6. Doppler Cloud Setup Workflow

For teams utilizing Doppler for cloud synchronization:

### 1. Configure Doppler CLI

```bash
# Run the automated setup helper
bash infra/scripts/doppler-setup.sh
```

### 2. Running Services with Doppler Injected Variables

```bash
# Run the full monorepo with Doppler dev secrets
doppler run -- bun run dev

# Run only web app
doppler run -- bun run dev:web

# Run agent worker
doppler run -- bun run dev:agent
```

---

## 7. Security Best Practices & Audit Checklist

1. **Never Log Plaintext Secrets**: Always pass secret values through `maskSecret()` before writing to `console.log` or Python `logger`.
2. **Short In-Memory Caching TTL**: `SecretsManager` caches fetched secrets in memory for a maximum of 300 seconds (5 minutes) to facilitate rapid secret rotation without container restarts.
3. **Automated Secret Rotation**: Database and API credentials in Vault/Doppler should be rotated on a 90-day schedule using automated CI/CD runners.
4. **Least Privilege Tokens**: In staging/production, applications run with restricted AppRole / Doppler Service Tokens scoped only to their specific paths.
