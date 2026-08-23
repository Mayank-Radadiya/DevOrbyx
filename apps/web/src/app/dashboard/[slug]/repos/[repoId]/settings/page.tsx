import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { Building2, ChevronRight, Settings } from "lucide-react";
import { db, orgs, orgMemberships, repos, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { RepoAISettingsView } from "@/components/repos/repo-ai-settings-view";
import { TestingConfigView } from "@/components/repos/testing-config-view";

export const dynamic = "force-dynamic";

interface RepoAISettingsPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoAISettingsPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `Repo AI Settings | ${slug} | DevOrbit`,
    description: `Manage AI feature toggles for repository ${repoId}.`,
  };
}

const MAINTAINER_ROLES: OrgRole[] = ["owner", "maintainer"];

export default async function RepoAISettingsPage({ params }: RepoAISettingsPageProps) {
  const { slug, repoId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/settings`);
  }

  const [org] = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  const [userMembership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  const currentUserRole = userMembership.role as OrgRole;
  const canManage = MAINTAINER_ROLES.includes(currentUserRole);

  const [repo] = await db
    .select({
      id: repos.id,
      fullName: repos.fullName,
      isActive: repos.isActive,
      aiIssueTriageEnabled: repos.aiIssueTriageEnabled,
      aiPrReviewEnabled: repos.aiPrReviewEnabled,
      testCommand: repos.testCommand,
      lintCommand: repos.lintCommand,
    })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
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
            <span className="font-mono">{repo.fullName}</span>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Settings className="size-4" />
              <span>Settings</span>
            </span>
          </div>

          <div>
            <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
              <span>AI Features</span>
              <Badge variant="secondary" className="font-mono text-xs font-normal">
                {repo.fullName}
              </Badge>
              {!repo.isActive && <Badge variant="destructive">Inactive</Badge>}
            </h1>
            <p className="max-w-2xl text-muted-foreground text-sm">
              Control which AI features run automatically for this repository.
            </p>
          </div>
        </div>

        <RepoAISettingsView
          orgId={org.id}
          repoId={repo.id}
          canManage={canManage}
          aiIssueTriageEnabled={repo.aiIssueTriageEnabled}
          aiPrReviewEnabled={repo.aiPrReviewEnabled}
        />

        <TestingConfigView
          orgId={org.id}
          repoId={repo.id}
          initialTestCommand={repo.testCommand}
          initialLintCommand={repo.lintCommand}
          canEdit={canManage}
        />
      </div>
    </div>
  );
}
