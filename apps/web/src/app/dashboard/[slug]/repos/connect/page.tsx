import type { Metadata } from "next";
import { loadRepositoryWorkspace } from "@/components/repos/repo-connect-access";
import { RepoConnectView } from "@/components/repos/repo-connect-view";

export const dynamic = "force-dynamic";

interface RepoConnectPageProps {
  params: Promise<{
    slug: string;
  }>;
}

/** Describes the existing repository connection route. */
export async function generateMetadata({ params }: RepoConnectPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Connect Repositories | ${slug} | DevOrbyx`,
    description: `Connect, activate, and monitor codebase ingestion for ${slug} on DevOrbyx.`,
  };
}

/** Loads repository connection for members of the requested workspace. */
export default async function RepoConnectPage({ params }: RepoConnectPageProps) {
  const { slug } = await params;
  const { org, role } = await loadRepositoryWorkspace(slug, "/connect");

  return (
    <RepoConnectView
      orgId={org.id}
      orgSlug={org.slug}
      orgName={org.name}
      githubInstallationId={org.githubInstallationId}
      currentUserRole={role}
    />
  );
}
