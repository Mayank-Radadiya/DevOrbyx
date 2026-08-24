import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  CreditCard,
  DollarSign,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  ScrollText,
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
}

export interface OrgNav {
  primary: NavItem[];
  settings: NavItem[];
}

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
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
