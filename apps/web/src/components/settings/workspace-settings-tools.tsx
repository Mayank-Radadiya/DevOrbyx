import Link from "next/link";
import {
  Shield,
  ScrollText,
  Webhook,
  Key,
  Radio,
  ShieldCheck,
  Database,
  Download,
} from "lucide-react";
import type { OrgRole } from "@/db";
import { Button } from "@/components/ui/button";
import { canShowWorkspaceSetting } from "./workspace-settings-frame";

const settingsLinks = [
  {
    icon: Shield,
    title: "Custom AI Guardrails",
    description:
      "Configure explicit compliance rules, coding standards, and review guidelines enforced by the AI model during PR reviews and issue triage.",
    path: "guardrails",
    action: "Manage Guardrails",
  },
  {
    icon: ScrollText,
    title: "Audit Logs",
    description:
      "Review the immutable activity trail of member, billing, guardrail, and repository actions across the organization.",
    path: "audit-logs",
    action: "View Audit Logs",
  },
  {
    icon: Download,
    title: "Audit Export",
    description:
      "Preview the first 20 ledger entries for a date range and download the full export as CSV or JSON.",
    path: "audit",
    action: "Export Audit Logs",
  },
  {
    icon: ShieldCheck,
    title: "Network Security",
    description:
      "Restrict dashboard and API access to trusted corporate networks with IP allowlisting. Enterprise plan feature.",
    path: "security",
    action: "Manage IP Rules",
  },
  {
    icon: Shield,
    title: "Custom Policy Engine",
    description:
      "Define deterministic regex policy rules and standards to ban deprecated APIs and enforce internal security policies.",
    path: "security/rules",
    action: "Manage Rules",
  },
  {
    icon: Webhook,
    title: "Outbound Webhooks",
    description:
      "Register signed outbound endpoints and inspect delivery history for external integrations.",
    path: "webhooks",
    action: "Manage Webhooks",
  },
  {
    icon: Key,
    title: "Directory Sync (SCIM 2.0)",
    description:
      "Connect Okta, Azure AD, or Google Workspace to automate employee provisioning and instant de-provisioning.",
    path: "scim",
    action: "Configure SCIM",
  },
  {
    icon: Radio,
    title: "Audit Log Streaming (SIEM)",
    description:
      "Forward security audit events in real-time to external SIEM platforms like Datadog, Splunk, or custom HTTPS webhooks.",
    path: "audit-streaming",
    action: "Manage Streaming",
  },
  {
    icon: Database,
    title: "Data & Retention",
    description:
      "View your organization's data footprint and manage retention. Owner-only purge control included.",
    path: "data",
    action: "Manage Data",
  },
] as const;

/** Lists the settings destinations available to the current workspace role. */
export function WorkspaceSettingsTools({ orgSlug, role }: { orgSlug: string; role: OrgRole }) {
  const availableLinks = settingsLinks.filter(({ path }) => canShowWorkspaceSetting(path, role));
  return (
    <nav
      aria-labelledby="settings-tools-heading"
      className="min-w-0 space-y-3 border-t border-hairline pt-6"
    >
      <h2 id="settings-tools-heading" className="text-section font-medium tracking-tight">
        Workspace tools
      </h2>
      <ul className="divide-y divide-hairline rounded-(--radius-panel) border border-hairline">
        {availableLinks.map(({ icon: Icon, title, description, path, action }) => (
          <li
            key={path}
            className="flex flex-col items-start gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 gap-3">
              <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 space-y-1">
                <h3 className="text-sm font-semibold">{title}</h3>
                <p className="max-w-prose text-sm text-muted-foreground">{description}</p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              render={<Link href={`/dashboard/${orgSlug}/settings/${path}`} />}
            >
              {action}
            </Button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
