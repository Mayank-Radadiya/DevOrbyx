import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronRight,
  ShieldAlert,
} from "lucide-react";
import {
  db,
  dependencyVulnerabilities,
  orgMemberships,
  orgs,
  repos,
  type DependencyVulnerability,
  type OrgRole,
} from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { VulnerabilityTable } from "@/components/dependencies/vulnerability-table";

export const dynamic = "force-dynamic";

interface RepoDependenciesPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoDependenciesPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Dependency Vulnerabilities (SCA) | ${slug} | DevOrbyx`,
    description: `Software Composition Analysis and CVE vulnerability scanning for repository dependencies.`,
  };
}

/**
 * Task 131 — Software Composition Analysis (SCA) Dashboard Page.
 * Displays all detected dependency vulnerabilities from lockfiles and Google OSV.
 */
export default async function RepoDependenciesPage({ params }: RepoDependenciesPageProps) {
  const { slug, repoId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/dependencies`);
  }

  // 1. Fetch organization
  const [org] = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Fetch membership
  const [userMembership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  // 3. Fetch repository
  const [repo] = await db
    .select({ id: repos.id, fullName: repos.fullName, isActive: repos.isActive })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  const currentUserRole = userMembership.role as OrgRole;
  const canEdit = hasRequiredRole(currentUserRole, "contributor");

  // 4. Fetch all vulnerabilities for this repo
  const rows = await db
    .select()
    .from(dependencyVulnerabilities)
    .where(eq(dependencyVulnerabilities.repoId, repo.id))
    .orderBy(desc(dependencyVulnerabilities.createdAt));

  const initialVulnerabilities: DependencyVulnerability[] = rows;

  // Compute metrics
  const totalOpen = initialVulnerabilities.filter((v) => v.status === "open").length;
  const criticalCount = initialVulnerabilities.filter(
    (v) => v.status === "open" && v.severity === "critical"
  ).length;
  const highCount = initialVulnerabilities.filter(
    (v) => v.status === "open" && v.severity === "high"
  ).length;
  const mediumCount = initialVulnerabilities.filter(
    (v) => v.status === "open" && v.severity === "medium"
  ).length;
  const lowCount = initialVulnerabilities.filter(
    (v) => v.status === "open" && (v.severity === "low" || v.severity === "unknown")
  ).length;
  const resolvedCount = initialVulnerabilities.filter((v) => v.status === "resolved").length;
  const ignoredCount = initialVulnerabilities.filter((v) => v.status === "ignored").length;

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
          href={`/dashboard/${slug}/repos/${repoId}`}
          className="hover:text-foreground transition-colors"
        >
          {repo.fullName}
        </Link>
        <ChevronRight className="size-3 text-muted-foreground/60" />
        <span className="font-medium text-foreground">Dependencies</span>
      </nav>

      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Software Composition Analysis (SCA)</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Cross-referenced CVE and security advisories detected in lockfiles via Google OSV API.
          </p>
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {/* Total Open */}
        <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Open CVEs</span>
            <ShieldAlert
              className={`size-4 ${totalOpen > 0 ? "text-red-500" : "text-emerald-500"}`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight">{totalOpen}</span>
            <span className="text-xs text-muted-foreground">findings</span>
          </div>
        </div>

        {/* Critical & High */}
        <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Critical / High</span>
            <AlertCircle
              className={`size-4 ${criticalCount + highCount > 0 ? "text-red-500" : "text-muted-foreground"}`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-red-600 dark:text-red-400">
              {criticalCount + highCount}
            </span>
            <span className="text-xs text-muted-foreground">
              ({criticalCount} crit, {highCount} high)
            </span>
          </div>
        </div>

        {/* Medium & Low */}
        <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Medium / Low</span>
            <AlertTriangle className="size-4 text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight">{mediumCount + lowCount}</span>
            <span className="text-xs text-muted-foreground">
              ({mediumCount} med, {lowCount} low)
            </span>
          </div>
        </div>

        {/* Resolved & Ignored */}
        <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Resolved / Ignored</span>
            <CheckCircle2 className="size-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
              {resolvedCount}
            </span>
            <span className="text-xs text-muted-foreground">({ignoredCount} ignored)</span>
          </div>
        </div>
      </div>

      {/* Vulnerabilities Table */}
      <VulnerabilityTable
        initialVulnerabilities={initialVulnerabilities}
        orgSlug={slug}
        repoId={repoId}
        canEdit={canEdit}
      />
    </main>
  );
}
