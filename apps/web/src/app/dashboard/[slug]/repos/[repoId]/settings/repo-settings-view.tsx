import Link from "next/link";
import { PageHeader } from "@/components/redesign/page-header";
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
import { cn } from "@/lib/utils";
import type { OrgRole } from "@/db";

const TABS = [
  { key: "general", label: "General" },
  { key: "guardrails", label: "Guardrails" },
  { key: "model", label: "Model selection" },
  { key: "danger", label: "Danger zone" },
] as const;

export type RepoSettingsTab = (typeof TABS)[number]["key"];

/** Checks a settings tab supplied by a route or deep link. */
export function isRepoSettingsTab(value: string | undefined): value is RepoSettingsTab {
  return TABS.some((t) => t.key === value);
}

interface RepoSettingsViewProps {
  orgId: string;
  slug: string;
  repo: {
    id: string;
    isActive: boolean;
    ingestionStatus: string;
    aiIssueTriageEnabled: boolean;
    aiPrReviewEnabled: boolean;
    testCommand: string | null;
    lintCommand: string | null;
    updatedAt: string;
  };
  userRole: OrgRole;
  canManage: boolean;
  activeTab: RepoSettingsTab;
  chunkCount: number;
  zones: NoGoZoneRow[];
  rule: BlastRadiusRuleRow | null;
}

/** Renders the selected repository settings panel and the deep-link tabs. */
export function RepoSettingsView({
  orgId,
  slug,
  repo,
  userRole,
  canManage,
  activeTab,
  chunkCount,
  zones,
  rule,
}: RepoSettingsViewProps) {
  const basePath = `/dashboard/${slug}/repos/${repo.id}/settings`;

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-5 px-4 py-6 sm:px-8">
      <PageHeader
        title="Repository settings"
        description={!repo.isActive ? "Repository inactive" : undefined}
      />
      <nav
        aria-label="Repository settings"
        className="flex flex-wrap gap-x-4 gap-y-1 border-b border-hairline"
        data-testid="repo-settings-tabs"
      >
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "general" ? basePath : `${basePath}?tab=${t.key}`}
            aria-current={activeTab === t.key ? "page" : undefined}
            data-testid={`settings-tab-${t.key}`}
            className={cn(
              "inline-flex min-h-[var(--target)] items-center border-b-2 px-2 text-ui focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              activeTab === t.key
                ? "border-primary font-medium text-text"
                : "border-transparent text-text-muted hover:bg-surface-hover hover:text-text"
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {activeTab === "general" && (
        <div className="space-y-6">
          <RepoKnowledgeBaseView
            orgId={orgId}
            repoId={repo.id}
            canManage={canManage}
            initialStatus={repo.ingestionStatus}
            lastSyncedAt={repo.updatedAt}
            initialChunkCount={chunkCount}
          />

          <RepoAISettingsView
            orgId={orgId}
            repoId={repo.id}
            canManage={canManage}
            aiIssueTriageEnabled={repo.aiIssueTriageEnabled}
            aiPrReviewEnabled={repo.aiPrReviewEnabled}
          />

          <TestingConfigView
            orgId={orgId}
            repoId={repo.id}
            initialTestCommand={repo.testCommand}
            initialLintCommand={repo.lintCommand}
            canEdit={canManage}
          />
        </div>
      )}

      {activeTab === "guardrails" && (
        <GuardrailsConfigView
          orgId={orgId}
          repoId={repo.id}
          initialZones={zones}
          initialRule={rule}
          userRole={userRole}
        />
      )}

      {activeTab === "model" && (
        <section className="min-w-0 max-w-full [&_button[role=combobox]]:max-w-full">
          {canManage ? (
            <ModelConfigPicker orgId={orgId} repoId={repo.id} />
          ) : (
            <p className="rounded-xl border border-hairline bg-panel p-4 text-ui text-text-muted">
              Repository model settings are available to maintainers and owners.
            </p>
          )}
        </section>
      )}

      {activeTab === "danger" && (
        <RepoDangerZone orgId={orgId} slug={slug} repoId={repo.id} canManage={canManage} />
      )}
    </div>
  );
}
