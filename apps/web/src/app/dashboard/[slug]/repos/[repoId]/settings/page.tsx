import type { Metadata } from "next";
import Link from "next/link";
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
import { cn } from "@/lib/utils";
import { RepoAISettingsView } from "@/components/repos/repo-ai-settings-view";
import { RepoKnowledgeBaseView } from "@/components/repos/repo-knowledge-base-view";
import { TestingConfigView } from "@/components/repos/testing-config-view";
import {
  GuardrailsConfigView,
  type BlastRadiusRuleRow,
  type NoGoZoneRow,
} from "@/components/repos/guardrails-config-view";
import { ModelConfigPicker } from "@/components/settings/model-config-picker";
import { RepoDangerZone } from "@/components/repos/repo-danger-zone";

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
    title: `Repo Settings | ${slug} | DevOrbit`,
    description: `Repository settings for ${repoId}.`,
  };
}

const MAINTAINER_ROLES: OrgRole[] = ["owner", "maintainer"];

const TABS = [
  { key: "general", label: "General" },
  { key: "guardrails", label: "Guardrails" },
  { key: "model", label: "Model Selection" },
  { key: "danger", label: "Danger Zone" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

function isTabKey(value: string | undefined): value is TabKey {
  return TABS.some((t) => t.key === value);
}

export default async function RepoSettingsPage({ params, searchParams }: RepoSettingsPageProps) {
  const { slug, repoId } = await params;
  const { tab } = await searchParams;
  const activeTab: TabKey = isTabKey(tab) ? tab : "general";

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

  const basePath = `/dashboard/${org.slug}/repos/${repo.id}/settings`;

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
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
            <Link
              href={`/dashboard/${org.slug}`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <span>{org.name}</span>
            </Link>
            <span className="text-muted-foreground/60">/</span>
            <span className="font-mono">{repo.fullName}</span>
            <span className="text-muted-foreground/60">/</span>
            <span className="font-medium text-foreground">Settings</span>
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-foreground">Repository settings</h1>
          {!repo.isActive && (
            <p className="font-mono text-xs text-destructive">Repository inactive</p>
          )}

          <nav className="flex flex-wrap items-center gap-2 pt-1" data-testid="repo-settings-tabs">
            {TABS.map((t) => (
              <Link
                key={t.key}
                href={t.key === "general" ? basePath : `${basePath}?tab=${t.key}`}
                aria-current={activeTab === t.key ? "page" : undefined}
                data-testid={`settings-tab-${t.key}`}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-sm transition-colors",
                  activeTab === t.key
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        </div>

        {activeTab === "general" && (
          <div className="space-y-6">
            <RepoKnowledgeBaseView
              orgId={org.id}
              repoId={repo.id}
              canManage={canManage}
              initialStatus={repo.ingestionStatus}
              lastSyncedAt={repo.updatedAt.toISOString()}
              initialChunkCount={chunkCount}
            />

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
        )}

        {activeTab === "guardrails" && (
          <GuardrailsConfigView
            orgId={org.id}
            repoId={repo.id}
            initialZones={zones}
            initialRule={rule}
            userRole={userMembership.role}
          />
        )}

        {activeTab === "model" && <ModelConfigPicker orgId={org.id} repoId={repo.id} />}

        {activeTab === "danger" && (
          <RepoDangerZone orgId={org.id} slug={org.slug} repoId={repo.id} canManage={canManage} />
        )}
      </div>
    </div>
  );
}
