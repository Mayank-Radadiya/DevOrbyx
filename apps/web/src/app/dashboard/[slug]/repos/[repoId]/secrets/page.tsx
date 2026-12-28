import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { Building2, ChevronRight, KeyRound } from "lucide-react";
import { db, leakedSecrets, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { Badge } from "@/components/ui/badge";
import { SecretsTable } from "./secrets-table";

export const dynamic = "force-dynamic";

interface RepoSecretsPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoSecretsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Leaked Secrets | ${slug} | DevOrbyx`,
    description: "Detected hardcoded credentials and their triage status.",
  };
}

/**
 * Task 130 — Leaked Secrets Dashboard.
 *
 * Lists secret-scanner findings for the repository. By design the raw secret
 * value is never stored or rendered — only file location, type, and truncated
 * hint — so the alert itself cannot leak the credential via screenshots.
 */
export default async function RepoSecretsPage({ params }: RepoSecretsPageProps) {
  const { slug, repoId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/secrets`);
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

  const canTriage = hasRequiredRole(userMembership.role, "maintainer");

  // 4. Server-side query for findings (hints only — no secret material exists to select)
  const secrets = await db
    .select({
      id: leakedSecrets.id,
      commitSha: leakedSecrets.commitSha,
      filePath: leakedSecrets.filePath,
      lineNumber: leakedSecrets.lineNumber,
      secretType: leakedSecrets.secretType,
      status: leakedSecrets.status,
      createdAt: leakedSecrets.createdAt,
    })
    .from(leakedSecrets)
    .where(and(eq(leakedSecrets.orgId, org.id), eq(leakedSecrets.repoId, repo.id)))
    .orderBy(desc(leakedSecrets.createdAt))
    .limit(200);

  const initialSecrets = secrets.map((s) => ({
    id: s.id,
    commitSha: s.commitSha,
    filePath: s.filePath,
    lineNumber: s.lineNumber,
    secretType: s.secretType,
    status: s.status,
    createdAt: s.createdAt instanceof Date ? s.createdAt.toISOString() : String(s.createdAt),
  }));

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8" data-testid="secrets-page">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Breadcrumb Header */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
            <Link
              href={`/dashboard/${org.slug}`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <Link
              href={`/dashboard/${org.slug}/repos/${repo.id}/runs`}
              className="font-mono hover:text-foreground transition-colors"
            >
              {repo.fullName}
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <KeyRound className="size-4 text-primary" />
              <span>Leaked Secrets</span>
            </span>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
                <span>Leaked Secrets</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {repo.fullName}
                </Badge>
              </h1>
              <p className="max-w-2xl text-muted-foreground text-sm">
                Credentials detected in pushed commits by automated scanning. For your safety, the
                secret values themselves are never displayed or stored — revoke affected keys at the
                provider immediately.
              </p>
            </div>
          </div>
        </div>

        <SecretsTable
          orgId={org.id}
          repoId={repo.id}
          initialSecrets={initialSecrets}
          canTriage={canTriage}
        />
      </div>
    </div>
  );
}
