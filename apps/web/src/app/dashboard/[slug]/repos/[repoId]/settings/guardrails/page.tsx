import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: `Repo Guardrails | DevOrbyx`,
  description: "Moved to the repository settings Guardrails tab.",
};

/**
 * Task 74 page moved into the repo settings tab shell (Task 124). Kept as a
 * redirect so existing breadcrumbs/bookmarks keep working.
 */
export default async function RepoGuardrailsPage({
  params,
}: {
  params: Promise<{ slug: string; repoId: string }>;
}) {
  const { slug, repoId } = await params;
  redirect(`/dashboard/${slug}/repos/${repoId}/settings?tab=guardrails`);
}
