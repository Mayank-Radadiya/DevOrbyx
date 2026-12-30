import type { ComponentProps, ReactNode } from "react";
import { IpAllowlistManager } from "@/app/dashboard/[slug]/settings/security/ip-allowlist-manager";
import { AuditExportView } from "@/components/audit/audit-export-view";
import { defaultAuditExportRange } from "@/components/audit/export-range";
import { AuditSettingsPanel } from "@/components/audit/settings-screen";
import { AuditLogsTable } from "@/components/audit-logs/audit-table";
import { AuditStreamingTable } from "@/components/audit-streaming/audit-streaming-table";
import { EnterprisePaywallCard } from "@/components/audit-streaming/enterprise-paywall-card";
import { WorkspaceBillingView } from "@/components/billing/workspace-billing-view";
import { GuardrailsManagementView } from "@/components/guardrails/guardrails-management-view";
import { MembersTable } from "@/components/orgs/members-table";
import { CustomRulesView } from "@/components/security/rules/custom-rules-view";
import { ApiKeysManager } from "@/components/settings/api-keys-manager";
import { BudgetCapsManager } from "@/components/settings/budget-caps-manager";
import { ByokKeysManager } from "@/components/settings/byok-keys-manager";
import { CostsSettingsView } from "@/components/settings/costs-settings-view";
import { DangerZone } from "@/components/settings/danger-zone";
import { DataRetentionPanel } from "@/components/settings/data-retention-panel";
import { EnterpriseSettingsPanel } from "@/components/settings/enterprise-settings-panel";
import { GitHubSettingsView } from "@/components/settings/github-settings-view";
import { ScimConfig } from "@/components/settings/scim-config";
import { SSOConfiguration } from "@/components/settings/sso-configuration";
import { TeamSettingsSections } from "@/components/settings/team-settings-sections";
import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";
import { WorkspaceSettingsIntegrations } from "@/components/settings/workspace-settings-integrations";
import { WorkspaceSettingsTools } from "@/components/settings/workspace-settings-tools";
import { PendingInvitesList } from "@/components/team/pending-invites-list";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { WebhookList } from "@/components/webhooks/webhook-list";
import {
  buildAuditLedgerPreviewUrl,
  buildAuditLogsRequestUrl,
  type AuditLogEntry,
} from "@/lib/audit-logs";
import { PLAN_LIMITS } from "@/lib/billing/plans";
import {
  largeSpend,
  longRepo,
  longWorkspaceName,
  workspaceName,
  workspaceSlug,
} from "./fixture-data";
import type { PreviewSelection } from "./manifest";
import { previewClock, previewHref } from "./preview-url";

type Screen = PreviewSelection["screen"];
type Variant = PreviewSelection["variant"];
type Frame = ComponentProps<typeof WorkspaceSettingsFrame>;
type Context = {
  state: string;
  role: Frame["role"];
  org: Frame["org"] & { id: string };
  empty: boolean;
};
type Body = (context: Context) => ReactNode;

const orgId = workspaceSlug;
const orgSlug = workspaceSlug;
const orgPath = `/dashboard/${orgSlug}/settings`;
const orgApi = `/api/orgs/${orgId}`;
const userId = "preview-user";
const fixedDate = new Date(previewClock);
const expiry = "2026-06-20T12:00:00.000Z";
const range = defaultAuditExportRange(fixedDate);
const repoId = "preview-repo";
const fullName = "orchard-lab/orchard-hooks";

function rows<T>(
  { state, empty }: Pick<Context, "state" | "empty">,
  makeRow: (index: number) => T
): T[] {
  return Array.from({ length: empty ? 0 : state === "stress" ? 200 : 2 }, (_, index) =>
    makeRow(index)
  );
}

function memberTable(context: Context, showInvite: boolean) {
  return (
    <MembersTable
      orgId={orgId}
      orgSlug={orgSlug}
      currentUserId={userId}
      currentUserRole={context.role}
      showInvite={showInvite}
      initialMembers={rows(context, (i) => ({
        id: `member-${i}`,
        orgId,
        userId: i ? `user-${i}` : userId,
        role: i ? "viewer" : "owner",
        createdAt: previewClock,
        user: {
          id: i ? `user-${i}` : userId,
          githubUsername: i ? `reviewer-${i}` : "mina-patel",
          email: i ? `reviewer-${i}@example.invalid` : "mina@example.invalid",
          avatarUrl: null,
        },
      }))}
    />
  );
}

function General(context: Context) {
  const { org, role, empty } = context;
  return (
    <>
      <section aria-labelledby="preview-general-members" className="space-y-4">
        <h2 id="preview-general-members" className="text-section font-medium">
          Team members and permissions
        </h2>
        {memberTable(context, true)}
      </section>
      <WorkspaceSettingsIntegrations
        org={{ ...org, githubInstallationId: empty ? null : "8203" }}
        currentUserRole={role}
        slackInstallation={
          empty
            ? null
            : {
                teamName: "Orchard Lab",
                defaultChannelId: "approvals",
                defaultChannelName: "approvals",
              }
        }
      />
      <WorkspaceSettingsTools orgSlug={org.slug} role={role} />
      <DangerZone orgId={orgId} orgSlug={orgSlug} currentUserRole={role} />
    </>
  );
}

function Team(context: Context) {
  const invites = rows(context, (i) => ({
    id: `invite-${i}`,
    email: `candidate-${i}@example.invalid`,
    role: "viewer" as const,
    expiresAt: i === 0 ? expiry : "2026-06-10T12:00:00.000Z",
    isExpired: i !== 0,
  }));
  return (
    <TeamSettingsSections
      members={memberTable(context, false)}
      invites={
        context.role === "viewer" ? undefined : (
          <PendingInvitesList
            orgId={orgId}
            currentUserRole={context.role}
            initialInvites={invites}
            initialExpiryLabels={Object.fromEntries(
              invites.map((invite) => [invite.id, invite.isExpired ? null : "Expires in 5d"])
            )}
          />
        )
      }
    />
  );
}

function Costs(context: Context) {
  const { state, empty } = context;
  const unitsPerDollar = 10_000;
  const dailySpendUnits = Array<number>(empty ? 0 : 10).fill(0);
  const spendEvents = rows(context, (i) => ({
    repoName: state === "stress" && !i ? longRepo : `orchard-lab/service-${i + 1}`,
    runName: `Review #${i + 100}`,
    dayIndex: (i * 7) % 10,
  }));
  // Allocate in ten-thousandths of a dollar so the rendered totals reconcile exactly.
  const targetUnits = Math.round((state === "stress" ? largeSpend : 39.1234) * unitsPerDollar);
  const eventCount = Math.max(1, spendEvents.length);
  const unitsPerEvent = Math.floor(targetUnits / eventCount);
  const remainder = targetUnits % eventCount;
  const costs = spendEvents.map(({ repoName, runName, dayIndex }, i) => {
    const units = unitsPerEvent + (i < remainder ? 1 : 0);
    dailySpendUnits[dayIndex] += units;
    return { repoName, runName, spend: units / unitsPerDollar };
  });
  const total = dailySpendUnits.reduce((sum, units) => sum + units, 0) / unitsPerDollar;
  return (
    <div data-preview-chart-count={empty ? undefined : 1}>
      <CostsSettingsView
        grandTotal={total}
        repositories={costs.map(({ repoName, spend }, i) => ({
          id: `cost-repo-${i}`,
          name: repoName,
          spend,
        }))}
        runs={costs.map(({ runName, spend }, i) => ({
          id: `run-${i}`,
          name: runName,
          spend,
        }))}
        dailySeries={dailySpendUnits.map((units, i) => ({
          day: `2026-06-${String(i + 1).padStart(2, "0")}`,
          total: units / unitsPerDollar,
        }))}
        caps={
          empty
            ? []
            : [
                {
                  id: "cap",
                  capType: "per_org_monthly",
                  capAmount: "45",
                  currentSpend: String(total),
                  issueNumber: null,
                  repoName: null,
                },
              ]
        }
      />
    </div>
  );
}

function Billing({ state, empty, role }: Context) {
  const plan = state === "paid" || state === "payment-success" ? "pro" : "free";
  return (
    <WorkspaceBillingView
      orgId={orgId}
      isOwner={role === "owner"}
      currentPlan={plan}
      limits={PLAN_LIMITS[plan]}
      resetDate={new Date("2026-07-01T00:00:00Z")}
      activeRepos={empty ? 0 : 1}
      monthlyPrReviews={empty ? 0 : 3}
      monthlyChatQueries={empty ? 0 : 12}
      hasUsageRecord={!empty}
      failedOpen={state === "usage-error"}
      canManageSubscription={plan === "pro"}
      success={state === "payment-success"}
      canceled={state === "payment-canceled"}
    />
  );
}

function Sso({ state, empty }: Context) {
  if (state === "upgrade") return <EnterpriseSettingsPanel feature="sso" orgSlug={orgSlug} />;
  return (
    <SSOConfiguration
      orgId={orgId}
      orgSlug={orgSlug}
      spConfig={{
        entityId: "devorbyx-preview",
        baseUrl: "https://example.invalid",
        acsUrl: "https://example.invalid/api/auth/sso/saml/acs",
      }}
      initialConnections={
        empty
          ? []
          : [
              {
                id: "preview-sso",
                orgId,
                provider: "saml",
                status: "active",
                tenant: "orchard.example",
                product: "devorbit",
                metadataUrl: "https://orchard.example/saml",
                clientId: null,
                enforceSso: true,
                createdAt: fixedDate,
              },
            ]
      }
    />
  );
}

function Scim({ state, empty }: Context) {
  if (state === "upgrade") return <EnterpriseSettingsPanel feature="scim" orgSlug={orgSlug} />;
  return (
    <ScimConfig
      orgId={orgId}
      orgSlug={orgSlug}
      baseUrl={`https://example.invalid/api/scim/v2/${orgId}`}
      initialToken={
        empty
          ? null
          : {
              id: "preview-token",
              orgId,
              prefix: "do_scim_preview",
              createdAt: fixedDate,
              lastUsedAt: null,
            }
      }
    />
  );
}

function Network({ state, empty }: Context) {
  if (state === "upgrade") return <EnterpriseSettingsPanel feature="security" orgSlug={orgSlug} />;
  return (
    <IpAllowlistManager
      orgId={orgId}
      initialRules={
        empty
          ? []
          : [
              {
                id: "preview-network",
                cidrBlock: "192.0.2.0/24",
                description: "Office egress",
                createdAt: previewClock,
              },
            ]
      }
    />
  );
}

const scenarios = [
  { state: "populated", label: "Populated" },
  { state: "loading", label: "Loading" },
  { state: "empty", label: "Empty" },
  { state: "error", label: "Error" },
  { state: "stress", label: "Unbroken names and large data" },
];

function extra(state: string, label: string, role = "owner"): Variant {
  return { state, label, role };
}

const upgrade = extra("upgrade", "Enterprise upgrade required");
const viewer = extra("read-only", "Read-only viewer", "viewer");
const ownerOnly = extra("restricted", "Owner permissions required", "maintainer");

function screen(
  path: Frame["path"],
  id: string,
  title: string,
  body: Body,
  extras: Variant[] = [],
  readStates: string[] = []
): Screen {
  const appHref = path ? `${orgPath}/${path}` : orgPath;
  const variants: Variant[] = [
    ...scenarios.map((variant) => ({
      ...variant,
      role: "owner",
      appHref: variant.state === "populated" ? appHref : undefined,
    })),
    ...extras,
  ];
  return {
    id,
    title,
    wave: 2,
    variants,
    load: async (variant) => ({
      reads: reads(variant.state, path),
      default: ({ state, role }) => {
        const workspaceRole: Frame["role"] =
          role === "owner" || role === "maintainer" ? role : "viewer";
        const org = {
          id: orgId,
          slug: orgSlug,
          name: state === "stress" ? longWorkspaceName : workspaceName,
        };
        const identityStatus = path === "sso" || path === "scim";
        let content: ReactNode;
        if (state === "loading") {
          content = (
            <div role="status" aria-label={`Loading ${title}`} className="space-y-3">
              <Skeleton aria-hidden="true" className="h-12 motion-reduce:animate-none" />
              <Skeleton aria-hidden="true" className="h-36 motion-reduce:animate-none" />
            </div>
          );
        } else if (state === "error" && !readStates.includes(state)) {
          content = (
            <Alert variant="destructive">
              <AlertDescription>
                Could not load these settings.{" "}
                <a className="underline" href={previewHref(id, "populated", "owner")}>
                  Retry
                </a>
              </AlertDescription>
            </Alert>
          );
        } else if (state === "restricted") {
          content = (
            <Alert variant="info">
              <AlertDescription>Only workspace owners can access these settings.</AlertDescription>
            </Alert>
          );
        } else {
          content = body({ state, role: workspaceRole, org, empty: state === "empty" });
        }
        return (
          <WorkspaceSettingsFrame
            org={org}
            path={path}
            role={workspaceRole}
            navigationHref={(href) => {
              if (href === appHref) return previewHref(id, state, role);
              const screen = wave2a2PreviewScreens.find(({ variants }) =>
                variants.some((variant) => variant.appHref === href)
              );
              if (!screen) return previewHref(id, state, role);
              const sameRole = screen.variants.find(
                (variant) => variant.role === role && variant.state === "read-only"
              );
              return previewHref(
                screen.id,
                sameRole?.state ?? "populated",
                sameRole?.role ?? "owner"
              );
            }}
            status={
              identityStatus &&
              state !== "restricted" && (
                <Badge variant={state === "upgrade" ? "secondary" : "default"}>
                  {state === "upgrade" ? "Upgrade Required" : "Enterprise"}
                </Badge>
              )
            }
          >
            {content}
          </WorkspaceSettingsFrame>
        );
      },
    }),
  };
}

function auditLogRows(state: string): AuditLogEntry[] {
  return rows({ state, empty: state === "empty" }, (i) => ({
    id: `audit-${i}`,
    actorId: userId,
    action: "guardrail.updated",
    targetType: "guardrail",
    targetId: `guardrail-${i}`,
    metadata: { field: "severity" },
    createdAt: previewClock,
    actor: { id: userId, githubUsername: "mina-patel", email: "mina@example.invalid" },
  }));
}

function reads(state: string, path: Frame["path"]): Variant["reads"] {
  const failed = { status: 503, body: {} };
  const empty = state === "empty";
  const auditLogs = path === "audit-logs" ? auditLogRows(state) : null;
  return {
    // Keep the full stress dataset on one preview page, including after Strict Mode refetches it.
    ...(auditLogs && {
      [buildAuditLogsRequestUrl(orgId, 1)]: {
        body: { logs: auditLogs, pagination: { total: auditLogs.length, hasMore: false } },
      },
    }),
    [`${orgApi}/slack/channels`]: {
      body: { success: true, data: { channels: [{ id: "approvals", name: "approvals" }] } },
    },
    [`${orgApi}/budget-caps`]:
      state === "error"
        ? failed
        : {
            body: {
              data: empty
                ? []
                : [
                    {
                      id: "monthly-cap",
                      capType: "per_org_monthly",
                      capAmount: "45",
                      currentSpend: state === "stress" ? String(largeSpend) : "39.123456",
                      repoId: null,
                      repoName: null,
                      issueId: null,
                      issueNumber: null,
                      issueTitle: null,
                    },
                  ],
            },
          },
    [`${orgApi}/issues?page=1&pageSize=100`]: { body: { issues: [] } },
    [`${orgApi}/byok`]:
      state === "error"
        ? failed
        : {
            body: {
              data: empty
                ? []
                : [{ id: "provider", provider: "openai", isActive: true, updatedAt: previewClock }],
            },
          },
    [buildAuditLedgerPreviewUrl(orgId, range)]:
      state === "error"
        ? failed
        : {
            body: empty
              ? []
              : [
                  {
                    run_id: "preview-run",
                    authorizer: "Mina Patel",
                    plan: "Validate retry budgets.",
                    changes: "Updated the retry policy",
                    cost: 2.23,
                    outcome: "approved",
                    created_at: previewClock,
                  },
                ],
          },
  };
}

/** Exposes synthetic workspace settings views for the gallery registry. */
export const wave2a2PreviewScreens: readonly Screen[] = [
  screen("", "workspace-settings", "Organization settings", General),
  screen("team", "workspace-settings-team", "Team settings", Team, [viewer]),
  screen(
    "github",
    "workspace-settings-github",
    "GitHub App Integration",
    (context) => (
      <GitHubSettingsView
        org={{
          ...context.org,
          githubInstallationId:
            context.empty || context.state === "installation-owner" ? null : "8203",
        }}
        orgRepos={
          context.state === "installation-owner"
            ? []
            : rows(context, (i) => ({
                id: i ? `preview-repo-${i}` : repoId,
                githubRepoId: String(720 + i),
                fullName:
                  context.state === "stress" && !i ? longRepo : `orchard-lab/service-${i + 1}`,
                defaultBranch: "main",
                ingestionStatus: "ready",
              }))
        }
        isOwner={context.role === "owner"}
        sync={
          context.state === "sync-notice"
            ? "error"
            : context.state === "sync-success"
              ? "success"
              : undefined
        }
      />
    ),
    [
      extra("installation-owner", "Installation authority", "maintainer"),
      extra("sync-notice", "Partial sync"),
      extra("sync-success", "Sync complete"),
    ]
  ),
  screen(
    "guardrails",
    "workspace-settings-guardrails",
    "Custom AI Guardrails",
    (context) => (
      <GuardrailsManagementView
        orgId={orgId}
        orgSlug={orgSlug}
        currentUserRole={context.role}
        repos={[{ id: repoId, fullName }]}
        initialGuardrails={rows(context, (i) => ({
          id: `guardrail-${i}`,
          orgId,
          repoId: null,
          severity: "warning",
          isActive: true,
          name: `Review database migrations ${i + 1}`,
          description: "Check migrations for backwards compatibility.",
          createdAt: previewClock,
          updatedAt: previewClock,
        }))}
      />
    ),
    [viewer]
  ),
  screen(
    "security/rules",
    "workspace-settings-custom-rules",
    "Custom rules",
    (context) => (
      <CustomRulesView
        orgSlug={orgSlug}
        canManage={context.role === "owner" || context.role === "maintainer"}
        initialRules={rows(context, (i) => ({
          id: `rule-${i}`,
          orgId,
          description: "Flag use of the legacy client.",
          name: `Legacy client rule ${i + 1}`,
          regexPattern: "legacyClient",
          fileGlob: "src/**/*.ts",
          severity: i % 2 ? "low" : "high",
          isActive: i % 2 === 0,
          createdAt: fixedDate,
          updatedAt: fixedDate,
        }))}
      />
    ),
    [viewer]
  ),
  screen("security", "workspace-settings-network", "Network access", Network, [upgrade, ownerOnly]),
  screen("billing", "workspace-settings-billing", "Billing & Subscription", Billing, [
    viewer,
    extra("paid", "Paid plan"),
    extra("usage-error", "Usage unavailable"),
    extra("payment-success", "Payment successful"),
    extra("payment-canceled", "Payment canceled"),
  ]),
  screen("costs", "workspace-settings-costs", "LLM spend", Costs),
  screen(
    "budgets",
    "workspace-settings-budgets",
    "Budget caps",
    () => <BudgetCapsManager orgId={orgId} />,
    [ownerOnly],
    ["error"]
  ),
  screen(
    "keys",
    "workspace-settings-provider-keys",
    "Provider keys",
    () => <ByokKeysManager orgId={orgId} />,
    [ownerOnly],
    ["error"]
  ),
  screen("sso", "workspace-settings-sso", "Single sign-on", Sso, [upgrade, ownerOnly]),
  screen("scim", "workspace-settings-scim", "Directory sync", Scim, [upgrade, ownerOnly]),
  screen("developer/api-keys", "workspace-settings-api-keys", "Developer API Keys", (context) => (
    <ApiKeysManager
      orgId={orgId}
      initialTime={fixedDate.getTime()}
      initialKeys={rows(context, (i) => ({
        id: `key-${i}`,
        name: i ? `CI runner ${i + 1}` : "Review automation",
        prefix: "do_org_preview",
        scopes: ["read:repos"],
        expiresAt: null,
        lastUsedAt: i ? null : previewClock,
        createdAt: previewClock,
      }))}
    />
  )),
  screen(
    "audit-logs",
    "workspace-settings-audit-logs",
    "Organization Audit Logs",
    (context) => (
      <AuditSettingsPanel title="Activity Trail">
        <AuditLogsTable
          orgId={orgId}
          orgSlug={orgSlug}
          canExport={context.role === "owner"}
          initialLogs={auditLogRows(context.state)}
        />
      </AuditSettingsPanel>
    ),
    [extra("read-only", "Maintainer without export", "maintainer")]
  ),
  screen(
    "audit",
    "workspace-settings-audit-export",
    "Audit Log Export",
    () => (
      <AuditSettingsPanel title="Export controls">
        <AuditExportView orgId={orgId} initialRange={range} />
      </AuditSettingsPanel>
    ),
    [ownerOnly],
    ["error"]
  ),
  screen(
    "audit-streaming",
    "workspace-settings-audit-streaming",
    "Audit Log Streaming",
    (context) =>
      context.state === "upgrade" ? (
        <EnterprisePaywallCard orgSlug={orgSlug} />
      ) : (
        <AuditSettingsPanel title="Configured SIEM destinations">
          <AuditStreamingTable
            orgId={orgId}
            orgSlug={orgSlug}
            initialDestinations={rows(context, (i) => ({
              id: `destination-${i}`,
              orgId,
              provider: "custom_webhook",
              endpointUrl: `https://siem.example.invalid/ingest/${i}`,
              authToken: "••••••••",
              isActive: i % 2 === 0,
              createdAt: previewClock,
              updatedAt: previewClock,
            }))}
          />
        </AuditSettingsPanel>
      ),
    [upgrade, ownerOnly]
  ),
  screen("webhooks", "workspace-settings-webhooks", "Outbound Webhooks", (context) => (
    <AuditSettingsPanel title="Configured endpoints">
      <WebhookList
        orgId={orgId}
        initialWebhooks={rows(context, (i) => ({
          id: `webhook-${i}`,
          orgId,
          url: `https://hooks.example.invalid/events/${i}`,
          events: ["run.completed"],
          isActive: i % 2 === 0,
          createdAt: previewClock,
        }))}
      />
    </AuditSettingsPanel>
  )),
  screen(
    "data",
    "workspace-settings-data",
    "Data & Retention",
    ({ state, empty, role }) => (
      <DataRetentionPanel
        orgId={orgId}
        orgSlug={orgSlug}
        currentUserRole={role}
        defaultDialogOpen={state === "confirm"}
        initialFootprint={{
          repoCount: empty ? 0 : 2,
          embeddingRows: empty ? 0 : 212,
          codeEmbeddingRows: 0,
          totalEmbeddingRows: empty ? 0 : 212,
          eventLogRows: empty ? 0 : 46,
          storageBytes: empty ? 0 : 21_123_456,
          storageMB: empty ? 0 : 20.1,
        }}
      />
    ),
    [
      extra("confirm", "Destructive confirmation"),
      extra("read-only", "Maintainer without purge", "maintainer"),
    ]
  ),
];
