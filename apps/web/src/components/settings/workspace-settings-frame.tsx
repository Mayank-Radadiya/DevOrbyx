import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { OrgRole } from "@/db";
import { PageHeader } from "@/components/redesign/page-header";
import { SettingsShell } from "./settings-shell";

const groups = [
  { label: "Workspace", paths: ["", "team", "github"] },
  { label: "Policy", paths: ["guardrails", "security/rules", "security"] },
  { label: "Spend", paths: ["billing", "costs", "budgets", "keys"] },
  { label: "Access", paths: ["sso", "scim", "developer/api-keys"] },
  { label: "Evidence", paths: ["audit-logs", "audit", "audit-streaming", "webhooks", "data"] },
] as const;

type SettingsPath = (typeof groups)[number]["paths"][number];
type SettingsAccess = "member" | "maintainer" | "owner";

const pages: Record<
  SettingsPath,
  {
    label: string;
    title: string;
    description: string;
    access: SettingsAccess;
  }
> = {
  "": {
    label: "General",
    title: "Organization settings",
    description: "Manage workspace access and connected integrations.",
    access: "maintainer",
  },
  team: {
    label: "Team",
    title: "Team settings",
    description: "Manage workspace members, roles, and email invitations.",
    access: "member",
  },
  github: {
    label: "GitHub",
    title: "GitHub App Integration",
    description:
      "Connect the DevOrbyx GitHub App to sync repositories and enable AI pull request reviews.",
    access: "maintainer",
  },
  guardrails: {
    label: "Guardrails",
    title: "Custom AI Guardrails",
    description: "Set rules and compliance standards for AI pull request reviews and issue triage.",
    access: "member",
  },
  "security/rules": {
    label: "Custom rules",
    title: "Custom Policy Engine & Rules",
    description:
      "Define deterministic regex rules to enforce coding standards and block insecure patterns.",
    access: "member",
  },
  security: {
    label: "Network access",
    title: "IP Allowlisting",
    description: "Restrict workspace dashboard and API access to trusted networks.",
    access: "owner",
  },
  billing: {
    label: "Billing",
    title: "Billing & Subscription",
    description: "Review your subscription and manage payment details through Stripe.",
    access: "member",
  },
  costs: {
    label: "Costs",
    title: "LLM spend",
    description: "Review month-to-date LLM costs and daily spend for the last 30 days.",
    access: "maintainer",
  },
  budgets: {
    label: "Budget caps",
    title: "Budget caps",
    description: "Limit LLM spend per issue, repository, or organization.",
    access: "owner",
  },
  keys: {
    label: "Provider keys",
    title: "Provider keys",
    description:
      "Use your own Anthropic or OpenAI API keys for this organization’s LLM calls. Keys are stored in Vault.",
    access: "owner",
  },
  sso: {
    label: "Single sign-on",
    title: "Single Sign-On (SAML / OIDC)",
    description: "Let members sign in through your organization’s identity provider.",
    access: "owner",
  },
  scim: {
    label: "Directory sync",
    title: "SCIM 2.0 Directory Sync",
    description: "Provision and offboard workspace members from your identity provider.",
    access: "owner",
  },
  "developer/api-keys": {
    label: "Organization API keys",
    title: "Developer API Keys",
    description:
      "Manage scoped credentials for scripts and CI/CD pipelines that use the public REST API.",
    access: "maintainer",
  },
  "audit-logs": {
    label: "Audit logs",
    title: "Organization Audit Logs",
    description: "Review the security-relevant actions recorded for the organization.",
    access: "maintainer",
  },
  audit: {
    label: "Audit export",
    title: "Audit Log Export",
    description: "Export the audit ledger for a selected date range as CSV or JSON.",
    access: "owner",
  },
  "audit-streaming": {
    label: "Audit streaming",
    title: "Audit Log Streaming",
    description: "Stream real-time security events to Splunk, Datadog, or a custom HTTPS endpoint.",
    access: "owner",
  },
  webhooks: {
    label: "Webhooks",
    title: "Outbound Webhooks",
    description: "Deliver signed event payloads to external systems and review delivery attempts.",
    access: "maintainer",
  },
  data: {
    label: "Data & retention",
    title: "Data & Retention",
    description: "Review your organization’s data footprint and retention policy.",
    access: "maintainer",
  },
};

/** Determines which destinations to show in workspace settings navigation. */
export function canShowWorkspaceSetting(path: SettingsPath, role: OrgRole) {
  const { access } = pages[path];
  return (
    access === "member" || role === "owner" || (access === "maintainer" && role === "maintainer")
  );
}

const breadcrumbLink =
  "inline-block max-w-full truncate rounded-(--radius-control) align-bottom underline-offset-4 hover:text-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

interface WorkspaceSettingsFrameProps {
  org: { slug: string; name: string };
  path: SettingsPath;
  role: OrgRole;
  status?: ReactNode;
  children: ReactNode;
  testId?: string;
  /** Allows the fixture gallery to keep the mobile picker inside the preview. */
  navigationHref?: (appHref: string) => string;
}

/** Gives workspace settings one breadcrumb, one title and role-appropriate destinations. */
export function WorkspaceSettingsFrame({
  org,
  path,
  role,
  status,
  children,
  testId,
  navigationHref,
}: WorkspaceSettingsFrameProps) {
  const workspaceHref = `/dashboard/${org.slug}`;
  const settingsHref = `${workspaceHref}/settings`;
  const hrefFor = (item: SettingsPath) => {
    const href = item ? `${settingsHref}/${item}` : settingsHref;
    return navigationHref?.(href) ?? href;
  };
  const managesWorkspace = role === "owner" || role === "maintainer";
  const navigation = groups.map(({ label, paths }) => ({
    label,
    items: paths
      .filter((item) => item === path || canShowWorkspaceSetting(item, role))
      .map((item) => ({ label: pages[item].label, href: hrefFor(item) })),
  }));
  const page = pages[path];
  const content = (
    <div className="min-w-0 space-y-6">
      <PageHeader title={page.title} description={page.description} action={status} />
      {children}
    </div>
  );

  return (
    <div
      className="mx-auto w-full min-w-0 max-w-7xl space-y-4 px-4 py-6 text-text sm:px-6 lg:px-8"
      data-testid={testId}
    >
      <nav aria-label="Breadcrumb">
        <ol className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-text-muted">
          <li className="min-w-0 max-w-[min(100%,20rem)]">
            <Link className={breadcrumbLink} href={workspaceHref} title={org.name}>
              {org.name}
            </Link>
          </li>
          <li className="flex items-center gap-2">
            <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
            {path && managesWorkspace ? (
              <Link className={breadcrumbLink} href={settingsHref}>
                Settings
              </Link>
            ) : (
              <span
                aria-current={path ? undefined : "page"}
                className={path ? undefined : "font-medium text-text"}
              >
                Settings
              </span>
            )}
          </li>
          {path && (
            <li className="flex min-w-0 items-center gap-2">
              <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
              <span aria-current="page" className="font-medium text-text wrap-anywhere">
                {page.label}
              </span>
            </li>
          )}
        </ol>
      </nav>
      <Suspense fallback={content}>
        <SettingsShell
          activeHref={hrefFor(path)}
          groups={navigation}
          label="Workspace settings"
          className="[&_a[aria-current=page]]:border-s-2 [&_a[aria-current=page]]:border-s-primary [&_a[aria-current=page]]:font-semibold forced-colors:[&_a[aria-current=page]]:border-s-[Highlight]"
        >
          {content}
        </SettingsShell>
      </Suspense>
    </div>
  );
}
