import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, asc, count, eq } from "drizzle-orm";
import {
  db,
  blastRadiusRules,
  codeEmbeddings,
  noGoZones,
  orgs,
  orgMemberships,
  repos,
  type OrgRole,
} from "@/db";
import { getServerSession } from "@/lib/auth";
import type { BlastRadiusRuleRow, NoGoZoneRow } from "@/components/repos/guardrails-config-view";
import { isRepoSettingsTab, RepoSettingsView } from "./repo-settings-view";

export const dynamic = "force-dynamic";

interface RepoSettingsPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
  searchParams: Promise<{ tab?: string }>;
}

export async function generateMetadata({ params }: RepoSettingsPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `Repo Settings | ${slug} | DevOrbyx`,
    description: `Repository settings for ${repoId}.`,
  };
}

const MAINTAINER_ROLES: OrgRole[] = ["owner", "maintainer"];

/** Loads settings and the active tab for a repository member. */
export default async function RepoSettingsPage({ params, searchParams }: RepoSettingsPageProps) {
  const { slug, repoId } = await params;
  const { tab } = await searchParams;
  const activeTab = isRepoSettingsTab(tab) ? tab : "general";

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
      ingestionStatus: repos.ingestionStatus,
      updatedAt: repos.updatedAt,
      testCommand: repos.testCommand,
      lintCommand: repos.lintCommand,
    })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  let chunkCount = 0;
  try {
    const [countResult] = await db
      .select({ count: count(codeEmbeddings.id) })
      .from(codeEmbeddings)
      .where(eq(codeEmbeddings.repoId, repo.id));
    chunkCount = Number(countResult?.count || 0);
  } catch {
    chunkCount = 0;
  }

  let zones: NoGoZoneRow[] = [];
  let rule: BlastRadiusRuleRow | null = null;

  if (activeTab === "guardrails") {
    const zoneRows = await db
      .select({
        id: noGoZones.id,
        filePattern: noGoZones.filePattern,
        reason: noGoZones.reason,
        createdAt: noGoZones.createdAt,
      })
      .from(noGoZones)
      .where(eq(noGoZones.repoId, repo.id))
      .orderBy(asc(noGoZones.createdAt));

    zones = zoneRows.map((z) => ({
      id: z.id,
      filePattern: z.filePattern,
      reason: z.reason,
      createdAt: z.createdAt.toISOString(),
    }));

    const [ruleRow] = await db
      .select({
        id: blastRadiusRules.id,
        maxFilesChanged: blastRadiusRules.maxFilesChanged,
        maxLinesChanged: blastRadiusRules.maxLinesChanged,
      })
      .from(blastRadiusRules)
      .where(eq(blastRadiusRules.repoId, repo.id))
      .limit(1);

    rule = ruleRow
      ? {
          id: ruleRow.id,
          maxFilesChanged: ruleRow.maxFilesChanged,
          maxLinesChanged: ruleRow.maxLinesChanged,
        }
      : null;
  }

  return (
    <RepoSettingsView
      orgId={org.id}
      slug={org.slug}
      repo={{ ...repo, updatedAt: repo.updatedAt.toISOString() }}
      userRole={userMembership.role}
      canManage={canManage}
      activeTab={activeTab}
      chunkCount={chunkCount}
      zones={zones}
      rule={rule}
    />
  );
}
