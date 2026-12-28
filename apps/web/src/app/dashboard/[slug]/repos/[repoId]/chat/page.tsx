import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { Building2, BrainCircuit, ChevronRight, MessagesSquare } from "lucide-react";
import { db, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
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
    <div className="flex h-full min-h-screen flex-col bg-background">
      <div className="border-border/60 flex items-center gap-2 border-b px-4 py-2.5 text-muted-foreground text-sm">
        <Link
          href={`/dashboard/${org.slug}`}
          className="hover:text-foreground flex items-center gap-1.5 transition-colors"
        >
          <Building2 className="size-4" />
          <span>{org.name}</span>
        </Link>
        <ChevronRight className="text-muted-foreground/60 size-3.5" />
        <span className="font-mono">{repo.fullName}</span>
      </div>

      <div className="flex flex-1 items-center justify-center p-6">
        <div className="border-border/60 bg-card/60 shadow-xs w-full max-w-md space-y-4 rounded-2xl border p-8 text-center backdrop-blur-xs">
          <div className="bg-primary/10 text-primary border-primary/20 mx-auto flex size-14 items-center justify-center rounded-2xl border shadow-xs">
            <BrainCircuit className="size-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              {repo.fullName || "Chat"}
            </h1>
            <p className="text-muted-foreground text-sm leading-relaxed">
              Start a conversation grounded in this repository&apos;s indexed codebase — or pick up
              a previous chat from the sidebar.
            </p>
          </div>
          <div className="text-muted-foreground/70 flex items-center justify-center gap-1.5 text-[11px]">
            <MessagesSquare className="size-3.5" />
            <span>Every conversation is saved to your chat history</span>
          </div>
          <NewChatButton orgId={org.id} repoId={repo.id} size="default" className="w-full" />
        </div>
      </div>
    </div>
  );
}
