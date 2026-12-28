"use client";

import { useState } from "react";
import Link from "next/link";
import { Key, Copy, Check, ShieldCheck, Terminal, ExternalLink, Lock, Info } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
    <section
      id="authentication"
      data-testid="auth-guide-section"
      className="rounded-2xl border border-border/80 bg-card p-6 sm:p-8 shadow-xs space-y-6"
    >
      {/* Header & Token Generation CTA */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between border-b border-border/60 pb-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/20">
              <Lock className="size-4" />
            </span>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              Authentication
            </h2>
            <Badge
              variant="outline"
              className="text-xs font-mono font-normal border-primary/30 bg-primary/5 text-primary"
            >
              Bearer &lt;TOKEN&gt;
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground max-w-2xl">
            All programmatic requests to DevOrbyx REST APIs authenticate via Personal Access Tokens
            (PATs). Pass your secret token in the standard HTTP{" "}
            <code className="text-xs bg-muted px-1.5 py-0.5 rounded font-mono text-foreground">
              Authorization
            </code>{" "}
            header.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/settings/tokens"
            data-testid="generate-pat-link"
            className={buttonVariants({
              variant: "default",
              size: "sm",
              className:
                "gap-2 shadow-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90",
            })}
          >
            <Key className="size-4" />
            <span>Generate Personal Access Token</span>
            <ExternalLink className="size-3.5 opacity-70" />
          </Link>
        </div>
      </div>

      {/* Info Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Token Format */}
        <div className="rounded-xl border border-border/60 bg-background/60 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Key className="size-4 text-primary" />
            <span>Token Format</span>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Tokens always begin with the{" "}
            <code className="font-mono text-primary font-semibold">do_pat_</code> prefix followed by
            64 hexadecimal characters.
          </p>
        </div>

        {/* Authorization Header */}
        <div className="rounded-xl border border-border/60 bg-background/60 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Terminal className="size-4 text-chart-2" />
            <span>HTTP Header</span>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed font-mono">
            Authorization: Bearer do_pat_...
          </p>
        </div>

        {/* RBAC Inheritance */}
        <div className="rounded-xl border border-border/60 bg-background/60 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <ShieldCheck className="size-4 text-chart-1" />
            <span>Permissions</span>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Tokens strictly inherit your Role-Based Access Control (RBAC) permissions across each
            organization.
          </p>
        </div>
      </div>

      {/* Code Snippet Box */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          {/* Language Switcher Tabs */}
          <div className="flex items-center gap-1 bg-muted/70 p-1 rounded-lg border border-border/60">
            {(["curl", "javascript", "python"] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                data-testid={`lang-tab-${lang}`}
                onClick={() => setActiveLang(lang)}
                className={cn(
                  "px-3 py-1 text-xs font-medium rounded-md transition-all",
                  activeLang === lang
                    ? "bg-background text-foreground shadow-xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {SNIPPETS[lang].label}
              </button>
            ))}
          </div>

          {/* Copy Button */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="copy-snippet-button"
            onClick={handleCopy}
            className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground border-border/70"
          >
            {copied ? (
              <>
                <Check className="size-3.5 text-success" />
                <span className="text-success font-medium">Copied!</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5" />
                <span>Copy Code</span>
              </>
            )}
          </Button>
        </div>

        {/* Code Content Box */}
        <div className="relative rounded-xl border border-border/80 bg-neutral-950 p-4 font-mono text-xs text-neutral-100 overflow-x-auto shadow-inner">
          <pre className="leading-relaxed whitespace-pre-wrap">{currentCode}</pre>
        </div>
      </div>

      {/* Security Tip */}
      <div className="flex items-start gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-xs text-amber-200/90">
        <Info className="size-4 text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <span className="font-semibold text-amber-400">Security Best Practice</span>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Never commit raw Personal Access Tokens into public version control. Store tokens
            securely in environment variables (e.g.{" "}
            <code className="font-mono text-foreground">DEVORBIT_PAT</code>) or your secret manager.
            If a token is compromised, revoke it immediately under{" "}
            <Link href="/settings/tokens" className="underline text-foreground hover:text-primary">
              Personal Settings &gt; Access Tokens
            </Link>
            .
          </p>
        </div>
      </div>
    </section>
  );
}
