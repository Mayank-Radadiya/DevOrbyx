import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { BrainCircuit, ChevronRight } from "lucide-react";
import { db, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { EmptyState } from "@/components/ui/empty-state";
import { NewChatButton } from "@/components/repos/new-chat-button";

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
    <div className="mx-auto flex min-h-[min(36rem,70dvh)] w-full max-w-5xl flex-col gap-6 p-4 sm:p-6">
      <header className="space-y-2">
        <nav
          aria-label="Repository"
          className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground"
        >
          <Link
            href={`/dashboard/${org.slug}`}
            className="min-w-0 shrink-0 max-w-1/2 truncate rounded-md hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {org.name}
          </Link>
          <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{repo.fullName}</span>
        </nav>
        <h1 className="text-2xl font-semibold tracking-tight">Project Brain</h1>
      </header>

      <div className="flex flex-1 flex-col items-center justify-center rounded-[var(--radius-panel)] border border-border bg-surface px-4 py-8">
        <div className="flex size-12 items-center justify-center rounded-[var(--radius-panel)] border border-border bg-background text-muted-foreground">
          <BrainCircuit aria-hidden="true" className="size-6" />
        </div>
        <EmptyState
          className="max-w-md px-0 pt-4 pb-0"
          title="Start a conversation"
          description="Ask about this repository’s indexed code or pick up a previous conversation from chat history."
          action={<NewChatButton orgId={org.id} slug={slug} repoId={repo.id} size="default" />}
        />
      </div>
    </div>
  );
}
