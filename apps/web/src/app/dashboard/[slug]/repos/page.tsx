import type { Metadata } from "next";
import { loadRepositoryWorkspace } from "@/components/repos/repo-connect-access";
import { ReposIndexView } from "@/components/repos/repos-index-view";

export const dynamic = "force-dynamic";

type ReposPageProps = { params: Promise<{ slug: string }> };

/** Names the repository inventory for the requested workspace. */
export async function generateMetadata({ params }: ReposPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Repositories | ${slug} | DevOrbyx`,
    description: `Browse active repositories in the ${slug} workspace.`,
  };
}

/** Opens the active inventory for workspace members. */
export default async function ReposPage({ params }: ReposPageProps) {
  const { slug } = await params;
  const { org, role } = await loadRepositoryWorkspace(slug, "");
  return (
    <ReposIndexView
      key={org.id}
      orgId={org.id}
      orgSlug={org.slug}
      orgName={org.name}
      canManage={role === "owner" || role === "maintainer"}
    />
  );
}
