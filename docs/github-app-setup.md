# DevOrbit — GitHub App Setup & Credentials Guide

> **Standard Operating Procedure for Registering and Configuring the DevOrbit GitHub App**  
> Covers GitHub App creation, exact least-privilege permissions, webhook event subscriptions, Base64 RSA private key encoding, and secrets storage in Doppler, Vault, and local environments.

---

## 1. Overview & Architecture

DevOrbit integrates with GitHub via a dedicated **GitHub App** rather than a personal access token (PAT) or OAuth App. GitHub Apps provide superior security, granular repository-level permissions, short-lived installation access tokens, and webhook delivery for automated AI code reviews, triage, and branch management.

```mermaid
flowchart LR
    GH[GitHub App] -->|Webhooks: Push, PR, Issues| SRV[DevOrbit Backend / Webhook Handler]
    SRV -->|JWT Auth using RSA Private Key| API[GitHub API]
    API -->|Generate 1-Hour Token| INST[Installation Access Token]
    INST -->|Read code, triage, commit PRs| REPO[Target Repository]
```

### Core Security Principles

1. **Principle of Least Privilege**: Only request the exact permissions required for DevOrbit's core workflows (Contents, Issues, Pull requests, Metadata). Never request `Administration` or unneeded scopes.
2. **Zero Plaintext PEMs in Version Control**: Private keys (`*.pem`) are strictly ignored by `.gitignore` and must never be committed to Git.
3. **Single-Line Base64 Environment Injection**: Multiline RSA PEM files break `.env` parsers and container runtime environment variables. All keys must be Base64-encoded prior to injection.

---

## 2. Step-by-Step GitHub App Registration

### Step 2.1: Navigate to Developer Settings

- **For an Organization (Recommended for Team/Production)**:  
  `GitHub.com` → **Organization Settings** → **Developer settings** → **GitHub Apps** → **New GitHub App**  
  Direct URL: `https://github.com/organizations/<YOUR_ORG>/settings/apps/new`

- **For Personal Account (Development/Testing)**:  
  `GitHub.com` → **User Settings** → **Developer settings** → **GitHub Apps** → **New GitHub App**  
  Direct URL: `https://github.com/settings/apps/new`

---

### Step 2.2: Basic App Information

| Field                                                      | Recommended Value                                   | Notes                                     |
| :--------------------------------------------------------- | :-------------------------------------------------- | :---------------------------------------- |
| **GitHub App name**                                        | `DevOrbit` (or `DevOrbit-Dev` / `DevOrbit-Staging`) | Must be globally unique across GitHub     |
| **Homepage URL**                                           | `https://devorbit.io` (or `http://localhost:3000`)  | Main application URL                      |
| **Callback URL**                                           | `http://localhost:3000/api/github/callback`         | GitHub App installation callback URL      |
| **Expire user authorization tokens**                       | Checked (Enabled)                                   | Enhances security with short-lived tokens |
| **Request user authorization (OAuth) during installation** | Checked                                             | Associates installation with the user     |

---

### Step 2.3: Webhook Configuration

Under the **Webhook** section:

1. **Active**: Check the box (**Active**).
2. **Webhook URL**: Enter the placeholder endpoint:

   ```text
   https://example.com/api/github/webhooks
   ```

   > **Note**: For local development, update this URL with an ngrok or Cloudflare tunnel URL (e.g. `https://<tunnel-subdomain>.ngrok-free.app/api/github/webhooks`). For production, use `https://api.devorbit.io/api/github/webhooks`.

3. **Webhook Secret**: Generate a cryptographically secure 32-byte secret:

   ```bash
   openssl rand -hex 32
   ```

   Paste the generated secret into the **Webhook secret** field and save it for your environment config (`GITHUB_APP_WEBHOOK_SECRET`).

4. **SSL verification**: Select **Enable SSL verification**.

---

### Step 2.4: Repository Permission Scopes (Mandatory Least Privilege)

Expand the **Permissions** accordion and configure **Repository permissions** strictly as follows:

| Permission        | Access Level       | Purpose in DevOrbit                                                                               |
| :---------------- | :----------------- | :------------------------------------------------------------------------------------------------ |
| **Contents**      | **Read and write** | Read code files, clone repository for analysis, and push branches/commits for automated AI fixes. |
| **Issues**        | **Read and write** | Ingest incoming issue bodies and post automated AI triage comments, labels, and auto-rejections.  |
| **Pull requests** | **Read and write** | Create AI-generated pull requests, update PR descriptions, and submit automated review comments.  |
| **Metadata**      | **Read-only**      | Mandatory default for all GitHub Apps to query repository names, branches, and commit metadata.   |

> [!CAUTION]
> **Do NOT request Administration, Secrets, or any other permissions.**  
> Unnecessary permission scopes reduce user trust, trigger security alarms during installation, and violate the principle of least privilege.

Leave **Account permissions** and **Organization permissions** with no access unless explicitly required for separate administrative features.

---

### Step 2.5: Event Subscriptions

Under **Subscribe to events**, select the following **6 events**:

- [x] **Push** — Trigger analysis and sync workflows when commits are pushed.
- [x] **Issues** — Trigger AI triage when issues are opened, edited, or labeled.
- [x] **Pull request** — Trigger AI reviews, validations, and agent workflows on PR open/sync.
- [x] **Pull request review comment** — Ingest inline feedback and respond to reviewer questions.
- [x] **Issue comment** — Process interactive agent commands (e.g., `/fix`, `/triage`, `/explain`).
- [x] **Installation** (and **Installation target**) — Ingest installation created/deleted events to onboard or offboard tenants.

---

### Step 2.6: Installation Scope & App Creation

1. Under **Where can this GitHub App be installed?**:
   - Select **Any account** (Public) for multi-tenant SaaS / marketplace installations.
   - Select **Only on this account** (Private) for dedicated internal single-tenant deployments.
2. Click **Create GitHub App**.

### Step 2.7: App ID, Slug & Installation URL (findability record)

Record these where the team can find them — they must not live only in one engineer's head:

1. **App ID**: on the App settings page under **General** → **About** (numeric, e.g. `123456`). Save as `GITHUB_APP_ID`.
2. **App slug**. Save the URL-friendly name from `https://github.com/settings/apps/<app-slug>` as `NEXT_PUBLIC_GITHUB_APP_SLUG`.
3. **Installation state**. Set a dedicated `GITHUB_INSTALL_STATE_SECRET` of at least 32 characters on every web replica in the environment and configure shared `REDIS_URL` with Redis cache enabled. Generate the key with `openssl rand -hex 32`. The Connect GitHub control requests a signed, single-use state from DevOrbit before sending the organization owner to GitHub. State expires after 10 minutes.
4. **Marketplace installs**. Point the Marketplace Setup URL at `/api/github/callback`. The GitHub installation administrator signs in to DevOrbit and confirms **Create organization** before DevOrbit provisions and links the workspace.
5. **Reconnect**. To link a different installation, uninstall the previous installation in GitHub and wait for DevOrbit to show the app as disconnected. Refresh the available repositories if the old connection still appears. Then choose **Connect GitHub** again as a DevOrbit organization owner.

---

## 3. Generating and Securing Cryptographic Private Keys

### Step 3.1: Download Private Key (.pem)

1. On the newly created GitHub App page (under **General** settings), note your **App ID** (e.g., `123456`). Save this as `GITHUB_APP_ID`.
2. Scroll down to the **Private keys** section.
3. Click **Generate a private key**.
4. A `.pem` file will be downloaded to your computer (e.g., `devorbit.2026-08-19.private-key.pem`).

> [!IMPORTANT]
> **Never commit `.pem` files to Git.**  
> The project root `.gitignore` blocks `*.pem` files to prevent catastrophic credential leaks.

---

### Step 3.2: Base64 Encoding the Private Key

Multiline `.pem` files contain newlines (`\n`) and header/footer banners that notoriously break standard `.env` parsers, Docker Compose environment blocks, and cloud deployment providers (e.g. Vercel, AWS ECS).

Encode the downloaded `.pem` file into a single-line Base64 string:

#### macOS:

```bash
base64 -i devorbit.*.private-key.pem | tr -d '\n'
```

#### Linux:

```bash
base64 -w 0 devorbit.*.private-key.pem
```

#### Cross-Platform (Bun / Node.js):

```bash
bun -e 'console.log(Buffer.from(require("fs").readFileSync(process.argv[1])).toString("base64"))' devorbit.*.private-key.pem
```

The resulting string will look like `LS0tLS1CRUdJTiBSU0EgUFJJVkFURSBLRVktLS0t...`. Copy this single-line string for use in your environment configuration.

---

## 4. Environment & Secrets Management Configuration

DevOrbit supports three tiers of configuration injection: Local `.env.local`, HashiCorp Vault, and Doppler.

### 4.1: Local Machine Development (`.env.local`)

Add the following to your root `.env.local` or `apps/web/.env.local`:

```env
# GitHub App Integration
GITHUB_APP_ID=123456
GITHUB_APP_WEBHOOK_SECRET=your_generated_openssl_hex_secret
GITHUB_APP_PRIVATE_KEY=LS0tLS1CRUdJTiBSU0EgUFJJVkFURSBLRVktLS0t...base64_string_here...
```

---

### 4.2: HashiCorp Vault (Local Dev Container & Staging/Prod)

Store credentials in Vault under the `secret/devorbyx/github-app` path:

```bash
# Write to Vault KV-v2 engine
vault kv put secret/devorbyx/github-app \
  app_id="123456" \
  webhook_secret="your_generated_openssl_hex_secret" \
  private_key="LS0tLS1CRUdJTiBSU0EgUFJJVkFURSBLRVktLS0t..."
```

Or update `infra/scripts/init-vault.sh` for local container automated seeding.

---

### 4.3: Doppler Cloud Secrets Manager

For team cloud sync:

```bash
doppler secrets set \
  GITHUB_APP_ID="123456" \
  GITHUB_APP_WEBHOOK_SECRET="your_generated_openssl_hex_secret" \
  GITHUB_APP_PRIVATE_KEY="LS0tLS1CRUdJTiBSU0EgUFJJVkFURSBLRVktLS0t..."
```

---

## 5. Verification & Testing

To ensure that the Base64 private key parsing pipeline functions properly before running Octokit clients:

### 5.1: The Config Verification Test (CLI / REPL)

Run the following command to test Base64 decoding and RSA header verification:

```bash
bun -e '
const raw = process.env.GITHUB_APP_PRIVATE_KEY;
if (!raw) { console.error("GITHUB_APP_PRIVATE_KEY is unset"); process.exit(1); }
const decoded = Buffer.from(raw, "base64").toString("utf-8");
if (!decoded.startsWith("-----BEGIN RSA PRIVATE KEY-----") && !decoded.startsWith("-----BEGIN PRIVATE KEY-----")) {
  console.error("Invalid PEM Header:", decoded.slice(0, 40));
  process.exit(1);
}
console.log("✅ GitHub App Private Key decoded successfully!");
'
```

### 5.2: Automated Monorepo Tests

Run the monorepo test suite to verify configuration schemas and private key decoding helpers:

```bash
bun test apps/web/tests/github-app-config.test.ts
uv run pytest apps/api/tests/test_github_app_config.py
```

---

## 6. Summary Checklist

- [x] GitHub App created in Settings > Developer settings > GitHub Apps
- [x] Webhook placeholder URL configured (`https://example.com/api/github/webhooks`)
- [x] Webhook Secret generated via `openssl rand -hex 32`
- [x] Repository Permissions configured: **Contents (R/W)**, **Issues (R/W)**, **Pull requests (R/W)**, **Metadata (R)**
- [x] Event Subscriptions selected: **Push**, **Issues**, **Pull request**, **Pull request review comment**, **Issue comment**, **Installation**
- [x] Private Key downloaded and Base64-encoded
- [x] `*.pem` verified in `.gitignore`
- [x] Credentials saved to `.env.local`, Doppler, or Vault
