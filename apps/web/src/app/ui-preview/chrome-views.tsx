import { GovernanceLoop } from "@/components/landing/governance-loop";
import { Footer } from "@/components/layout/footer";
import { Header } from "@/components/layout/header";
import { MobileNav } from "@/components/layout/mobile-nav";
import { Sidebar } from "@/components/layout/sidebar";
import { PublicFooter } from "@/components/marketing/public-footer";
import { PublicHeader } from "@/components/marketing/public-header";
import { PageHeader } from "@/components/redesign/page-header";
import { SettingsShell } from "@/components/settings/settings-shell";
import { EmptyState } from "@/components/ui/empty-state";
import { SpendCapMeter } from "@/components/redesign/spend-cap-meter";
import { longWorkspaceName, workspaceName, workspaceSlug } from "@/lib/ui-preview/fixture-data";
import { previewHref } from "@/lib/ui-preview/preview-url";

/** Renders the shared public chrome with the real home anchor destination. */
export function PublicChrome() {
  return (
    <>
      <PublicHeader />
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 xl:px-8">
        <PageHeader title="Public navigation and footer" />
      </div>
      <GovernanceLoop />
      <PublicFooter />
    </>
  );
}

/** Renders the workspace frame with synthetic membership and approval counts. */
export function WorkspaceChrome({ state, role }: { state: string; role: string }) {
  const name = state === "stress" ? longWorkspaceName : workspaceName;
  const nav = {
    orgSlug: workspaceSlug,
    orgName: name,
    role,
    waitingApprovals: 3,
    orgs: [{ id: workspaceSlug, slug: workspaceSlug, name, role }],
  };
  return (
    <div className="flex min-h-svh flex-col">
      <MobileNav {...nav} />
      <Header className="max-md:hidden" />
      <div className="flex min-w-0 flex-1">
        <Sidebar {...nav} />
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <div className="px-4 py-6 sm:px-6 xl:px-8">
            <PageHeader
              className="grid-cols-1"
              title={
                <span className="block truncate" title={name}>
                  {name}
                </span>
              }
              description="Workspace overview"
            />
          </div>
          <Footer />
        </div>
      </div>
    </div>
  );
}

/** Keeps all settings picker destinations inside the fixture gallery. */
export function SettingsChrome({ role }: { role: string }) {
  const billing = previewHref("settings-shell", "populated", "owner");
  const restricted = previewHref("settings-shell", "restricted", "member");
  const groups = [
    {
      label: "Workspace",
      items: [
        { label: "Overview", href: previewHref("app-shell", "populated", "owner") },
        { label: "Budget", href: role === "member" ? restricted : billing },
      ],
    },
  ];
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 xl:px-8">
      <PageHeader title="Workspace settings" />
      <SettingsShell groups={groups} activeHref={role === "member" ? restricted : billing}>
        {role === "member" ? (
          <EmptyState
            title="Budget settings are restricted"
            description="Ask a workspace owner to review the cap."
          />
        ) : (
          <SpendCapMeter spent={420} cap={500} />
        )}
      </SettingsShell>
    </div>
  );
}
