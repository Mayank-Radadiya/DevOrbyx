import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { NewChatButton } from "@/components/repos/new-chat-button";
import { ChatWelcomeView } from "@/components/chat/chat-welcome-view";

export const dynamic = "force-dynamic";

interface RepoChatPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoChatPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `Project Brain | ${slug} | DevOrbyx`,
    description: `Conversational Project Brain for repository ${repoId}.`,
  };
}

/**
 * Chat welcome page. All conversations are forced through sessions — pick a
 * previous chat in the sidebar or start a new one here; there is no
 * sessionless chat input on this page.
 */
export default async function RepoChatPage({ params }: RepoChatPageProps) {
  const { slug, repoId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/chat`);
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
    .select({
      id: repos.id,
      fullName: repos.fullName,
      isActive: repos.isActive,
    })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  return (
    <ChatWelcomeView
      slug={slug}
      repoId={repo.id}
      header={
        <header className="space-y-1 border-b border-hairline pb-4">
          <h1 className="text-display font-medium tracking-display text-text">Project Brain</h1>
          <p className="text-ui text-text-muted">Saved conversations about this repository.</p>
        </header>
      }
      action={<NewChatButton orgId={org.id} slug={slug} repoId={repo.id} size="default" />}
    />
  );
}
