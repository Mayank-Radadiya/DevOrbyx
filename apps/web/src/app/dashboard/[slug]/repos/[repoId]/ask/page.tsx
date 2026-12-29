import { PageHeader } from "@/components/redesign/page-header";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { RepoAskView } from "@/components/repos/repo-ask-view";

export const dynamic = "force-dynamic";

interface RepoAskPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoAskPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `Ask Project Brain | ${slug} | DevOrbyx`,
    description: `Chat with the Project Brain about repository ${repoId}.`,
  };
}

/**
 * Task 61 — "Ask Project Brain" chat page. Any org member can open the view;
 * the chat API route enforces contributor+ for actual completions.
 */
export default async function RepoAskPage({ params }: RepoAskPageProps) {
  const { slug, repoId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/ask`);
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

  const [repo] = await db
    .select({ id: repos.id, fullName: repos.fullName, isActive: repos.isActive })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  return (
    <div className="min-w-0 px-4 py-6 sm:px-8">
      <div className="mx-auto min-w-0 max-w-4xl space-y-5">
        <PageHeader
          title="Ask Project Brain"
          description="Ask a one-off question about this repository’s indexed code."
          action={
            <div className="flex flex-wrap items-center gap-3">
              {!repo.isActive && <Badge variant="destructive">Inactive</Badge>}
              <Link
                href={`/dashboard/${slug}/repos/${repoId}/chat`}
                className="inline-flex min-h-[var(--target)] items-center rounded-md text-ui text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Open saved chats
              </Link>
            </div>
          }
        />

        <RepoAskView
          orgId={org.id}
          repoId={repo.id}
          repoFullName={repo.fullName}
          userRole={userMembership.role}
        />
      </div>
    </div>
  );
}
