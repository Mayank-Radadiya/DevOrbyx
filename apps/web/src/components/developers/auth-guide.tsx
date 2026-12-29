"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Copy, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { publicFocus } from "@/components/marketing/public-footer";
import { cn } from "@/lib/utils";

type SnippetLanguage = "curl" | "javascript" | "python";

const SNIPPETS: Record<
  SnippetLanguage,
  { label: string; code: (orgId: string, patToken: string) => string }
> = {
  curl: {
    label: "cURL",
    code: (orgId, patToken) => `# 1. List connected repositories
curl -X GET "https://api.devorbit.dev/api/orgs/${orgId}/repos" \\
  -H "Authorization: Bearer ${patToken}" \\
  -H "Accept: application/json"

# 2. Query AI activity feed (PR reviews & triage)
curl -X GET "https://api.devorbit.dev/api/orgs/${orgId}/ai-actions?limit=10" \\
  -H "Authorization: Bearer ${patToken}"`,
  },
  javascript: {
    label: "TypeScript / Fetch",
    code: (orgId, patToken) => `const ORG_ID = "${orgId}";
const PAT_TOKEN = "${patToken}";

// Fetch active repositories for your organization
async function fetchDevOrbitRepos() {
  const response = await fetch(\`https://api.devorbit.dev/api/orgs/\${ORG_ID}/repos\`, {
    headers: {
      "Authorization": \`Bearer \${PAT_TOKEN}\`,
      "Accept": "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(\`DevOrbyx API error: \${response.statusText}\`);
  }

  const repos = await response.json();
  console.log("Connected repositories:", repos);
  return repos;
}`,
  },
  python: {
    label: "Python",
    code: (orgId, patToken) => `import requests

ORG_ID = "${orgId}"
PAT_TOKEN = "${patToken}"

headers = {
    "Authorization": f"Bearer {PAT_TOKEN}",
    "Accept": "application/json",
}

# Fetch organization audit logs
response = requests.get(
    f"https://api.devorbit.dev/api/orgs/{ORG_ID}/audit-logs",
    headers=headers,
    params={"limit": 20}
)
response.raise_for_status()

audit_logs = response.json()
print("Audit events:", audit_logs["logs"])`,
  },
};

/** Explains token authentication and provides copyable request examples. */
export function AuthGuide() {
  const [activeLang, setActiveLang] = useState<SnippetLanguage>("curl");
  const [copied, setCopied] = useState(false);

  const sampleOrgId = "11111111-1111-1111-1111-111111111111";
  const samplePat = "do_pat_9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d";

  const currentCode = SNIPPETS[activeLang].code(sampleOrgId, samplePat);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  return (
    <section id="authentication" data-testid="auth-guide-section" aria-labelledby="authentication-heading" className="min-w-0 scroll-mt-20 space-y-4">
      <div className="space-y-1">
        <h2 id="authentication-heading" className="text-section font-medium tracking-tight">Authentication</h2>
        <p className="max-w-prose text-ui text-text-muted">
          Authenticate each request with a Personal Access Token in the HTTP
          {" "}<code className="font-mono text-text" translate="no">Authorization</code>{" "}header.
        </p>
      </div>

      <div className="grid min-w-0 rounded-xl border border-hairline bg-panel lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 space-y-4 p-4 sm:p-6">
          <dl className="divide-y divide-hairline">
            <div className="space-y-1 pb-3">
              <dt className="text-ui font-medium">Token format</dt>
              <dd className="text-caption text-text-muted">
                Tokens begin with <code className="font-mono text-text" translate="no">do_pat_</code>{" "}
                followed by 64 hexadecimal characters.
              </dd>
            </div>
            <div className="space-y-1 py-3">
              <dt className="text-ui font-medium">HTTP header</dt>
              <dd className="font-mono text-caption text-text-muted wrap-anywhere" translate="no">
                Authorization: Bearer &lt;TOKEN&gt;
              </dd>
            </div>
            <div className="space-y-1 pt-3">
              <dt className="text-ui font-medium">Permissions</dt>
              <dd className="text-caption text-text-muted">
                The token inherits your role-based permissions in each organization.
              </dd>
            </div>
          </dl>
          <Button
            data-testid="generate-pat-link"
            className="min-h-(--target) max-w-full whitespace-normal"
            render={<Link href="/settings/tokens" />}
          >
            Generate Personal Access Token
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </Button>
        </div>

        <div className="flex min-w-0 flex-col rounded-b-xl border-t border-hairline bg-surface lg:rounded-s-none lg:rounded-e-xl lg:border-s lg:border-t-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline p-3">
            <div role="group" aria-label="Request example language" className="flex flex-wrap gap-1 rounded-lg bg-segmented-track">
              {(["curl", "javascript", "python"] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  data-testid={`lang-tab-${lang}`}
                  aria-pressed={activeLang === lang}
                  onClick={() => setActiveLang(lang)}
                  className={cn(
                    "min-h-(--target) scroll-mt-16 rounded-lg px-2 text-caption font-medium hover:bg-surface-hover hover:text-text",
                    publicFocus,
                    activeLang === lang
                      ? "bg-surface-raised text-text underline decoration-2 underline-offset-4 shadow-[var(--shadow-card)]"
                      : "text-text-muted"
                  )}
                >
                  {SNIPPETS[lang].label}
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="copy-snippet-button"
              onClick={handleCopy}
              className="min-h-(--target) scroll-mt-16"
            >
              {copied ? <Check className="size-4 text-success" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
              <span aria-live="polite">{copied ? "Copied!" : "Copy Code"}</span>
            </Button>
          </div>
          <pre
            tabIndex={0}
            aria-label="Request example"
            className={cn("min-w-0 flex-1 overflow-x-auto p-4 font-mono text-caption text-text sm:p-6", publicFocus)}
            translate="no"
          >
            <code>{currentCode}</code>
          </pre>
        </div>
      </div>

      <div className="flex items-start gap-2 text-caption text-text-muted">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p className="max-w-prose">
          Store tokens in an environment variable such as <code className="font-mono text-text" translate="no">DEVORBIT_PAT</code>{" "}
          or a secret manager. If a token is exposed, revoke it in{" "}
          <Link href="/settings/tokens" className={cn("rounded-md text-primary underline underline-offset-4", publicFocus)}>
            Personal Settings &gt; Access Tokens
          </Link>
          .
        </p>
      </div>
    </section>
  );
}
