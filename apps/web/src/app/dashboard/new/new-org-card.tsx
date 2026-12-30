import { CreateOrgForm } from "@/components/orgs/create-org-form";

/** Introduces workspace creation and provides the invitation alternative. */
export function NewOrgCard() {
  return (
    <div className="space-y-4">
      <section
        aria-labelledby="create-workspace-title"
        className="rounded-xl border border-hairline bg-panel p-4 sm:p-8"
      >
        <header className="mb-6 space-y-2 border-b border-hairline pb-4">
          <h1 id="create-workspace-title" className="text-display font-medium tracking-display">
            Create your organization
          </h1>
          <p className="text-ui text-text-muted">
            Set up an organization workspace to manage agents, repositories, and team members.
          </p>
        </header>
        <CreateOrgForm />
      </section>
      <p className="text-caption text-text-muted">
        Joining an existing organization? Ask an organization owner for an invite link.
      </p>
    </div>
  );
}
