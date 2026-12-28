import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import {
  Building2,
  CheckCircle2,
  ChevronRight,
  Code2,
  Settings,
  Shield,
  ShieldAlert,
} from "lucide-react";
import { customRules, db, orgMemberships, orgs, type CustomRule, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { CustomRulesTable } from "@/components/security/rules/custom-rules-table";

export const dynamic = "force-dynamic";

interface CustomRulesSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({
  params,
}: CustomRulesSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Custom Policy Engine & Rules | ${slug} | DevOrbyx`,
    description: `Configure deterministic regex security rules and coding standards for ${slug} on DevOrbyx.`,
  };
}

/**
 * Task 132 — Custom Policy Engine & Rule Builder UI.
 * Allows organization maintainers/owners to define, test, and enforce custom regex policy rules.
 */
export default async function CustomRulesSettingsPage({ params }: CustomRulesSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/security/rules`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Check current user's membership and permissions (maintainer/owner required)
  const [userMembership] = await db
    .select({
      role: orgMemberships.role,
    })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  const currentUserRole = userMembership.role as OrgRole;
  const canManage = hasRequiredRole(currentUserRole, "maintainer");

  // 3. Fetch all custom rules configured for this organization
  const rulesRows = await db
    .select()
    .from(customRules)
    .where(eq(customRules.orgId, org.id))
    .orderBy(desc(customRules.createdAt));

  const initialRules: CustomRule[] = rulesRows;

  // Compute summary stats
  const totalRules = initialRules.length;
  const activeRules = initialRules.filter((r) => r.isActive).length;
  const criticalHighRules = initialRules.filter(
    (r) => r.severity === "critical" || r.severity === "high"
  ).length;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 space-y-6">
      {/* Breadcrumb Navigation */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1.5 text-xs text-muted-foreground"
      >
        <Link
          href={`/dashboard/${slug}`}
          className="flex items-center gap-1 hover:text-foreground transition-colors"
        >
          <Building2 className="size-3.5" />
          {org.name}
        </Link>
        <ChevronRight className="size-3 text-muted-foreground/60" />
        <Link
          href={`/dashboard/${slug}/settings`}
          className="flex items-center gap-1 hover:text-foreground transition-colors"
        >
          <Settings className="size-3.5" />
          Settings
        </Link>
        <ChevronRight className="size-3 text-muted-foreground/60" />
        <Link
          href={`/dashboard/${slug}/settings/security`}
          className="hover:text-foreground transition-colors"
        >
          Security
        </Link>
        <ChevronRight className="size-3 text-muted-foreground/60" />
        <span className="font-medium text-foreground">Custom Rules</span>
      </nav>

      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Code2 className="size-6 text-primary" />
            Custom Policy Engine & Rules
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Define deterministic regex security rules to enforce internal coding standards and block
            insecure patterns.
          </p>
        </div>
      </div>

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Total Rules</span>
            <Shield className="size-4 text-primary" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight">{totalRules}</span>
            <span className="text-xs text-muted-foreground">configured</span>
          </div>
        </div>

        <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Active Enforcement</span>
            <CheckCircle2 className="size-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
              {activeRules}
            </span>
            <span className="text-xs text-muted-foreground">
              ({totalRules - activeRules} inactive)
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Critical & High</span>
            <ShieldAlert className="size-4 text-red-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-red-600 dark:text-red-400">
              {criticalHighRules}
            </span>
            <span className="text-xs text-muted-foreground">high impact policies</span>
          </div>
        </div>
      </div>

      {/* Custom Rules Management Table */}
      <CustomRulesTable initialRules={initialRules} orgSlug={slug} canManage={canManage} />
    </main>
  );
}
