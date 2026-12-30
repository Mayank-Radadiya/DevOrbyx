import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  ClipboardCheck,
  CreditCard,
  DollarSign,
  GitBranch,
  GitFork,
  KeyRound,
  LayoutDashboard,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  Settings,
  Shield,
  Users,
  Wallet,
} from "lucide-react";

/**
 * Single source of truth for workspace navigation links.
 *
 * Consumed by both the desktop Sidebar and the mobile Sheet nav so the two
 * surfaces can never drift apart (no navigation gaps on mobile).
 */
export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Match only the exact pathname instead of any nested route. */
  exact?: boolean;
  /** Leave overview current while a shortcut shares its destination. */
  matchCurrent?: false;
  waitingCount?: number;
  exclude?: string;
}

export interface OrgNav {
  primary: NavItem[];
  settings: NavItem[];
}

/** Keeps the existing workspace and management link collections available to callers. */
export function buildOrgNav(orgSlug: string): OrgNav {
  const base = `/dashboard/${orgSlug}`;

  return {
    primary: [
      { label: "Overview", href: base, icon: LayoutDashboard, exact: true },
      { label: "Repos", href: `${base}/repos`, icon: GitBranch },
      { label: "Activity", href: `${base}/activity`, icon: Activity },
      { label: "Analytics", href: `${base}/analytics`, icon: BarChart3 },
    ],
    settings: [
      { label: "Settings", href: `${base}/settings`, icon: Settings, exact: true },
      { label: "Team", href: `${base}/settings/team`, icon: Users },
      { label: "Billing", href: `${base}/settings/billing`, icon: CreditCard },
      { label: "Costs", href: `${base}/settings/costs`, icon: DollarSign },
      { label: "Budgets", href: `${base}/settings/budgets`, icon: Wallet },
      { label: "Keys", href: `${base}/settings/keys`, icon: KeyRound },
      { label: "Guardrails", href: `${base}/settings/guardrails`, icon: Shield },
      { label: "Audit Logs", href: `${base}/settings/audit-logs`, icon: ScrollText },
    ],
  };
}

/** Returns true when `href` is the active route for `pathname`. */
export function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (item.matchCurrent === false) return false;
  if (item.exclude && (pathname === item.exclude || pathname.startsWith(`${item.exclude}/`))) return false;
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export interface WorkspaceNavGroup {
  label: string;
  items: NavItem[];
}

/** Links to the approvals queue on the workspace overview. */
export function workspaceApprovalsHref(orgSlug: string): string {
  return `/dashboard/${orgSlug}#approvals`;
}

/** Groups workspace routes and shows policy shortcuts for verified roles. */
export function buildWorkspaceNav(orgSlug: string, role?: string, waitingCount?: number): WorkspaceNavGroup[] {
  const base = `/dashboard/${orgSlug}`;
  const { primary: [overview, repos, activity, analytics], settings } = buildOrgNav(orgSlug);
  const customRules: NavItem = {
    label: "Custom Rules", href: `${base}/settings/security/rules`, icon: SlidersHorizontal,
  };
  const networkAccess: NavItem = {
    label: "Network Access", href: `${base}/settings/security`, icon: Shield, exact: true,
  };

  return [
    { label: "Review", items: [
      overview,
      { label: "Approvals", href: workspaceApprovalsHref(orgSlug), icon: ClipboardCheck, matchCurrent: false, waitingCount },
      activity,
    ] },
    { label: "Code", items: [
      { ...repos, exclude: `${base}/repos/connect` },
      { label: "Connect", href: `${base}/repos/connect`, icon: GitFork },
    ] },
    { label: "Oversight", items: [
      analytics,
      { label: "Security", href: `${base}/security`, icon: ShieldCheck },
    ] },
    { label: "Administration", items: [
      settings[0],
      ...(role === "maintainer" || role === "owner" ? [customRules] : []),
      ...(role === "owner" ? [networkAccess] : []),
      ...settings.slice(1),
    ] },
  ];
}
