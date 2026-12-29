import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { db, chatMessages, chatSessions, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { RepoChatView } from "@/components/repos/repo-chat-view";
import type { Message } from "ai/react";

export const dynamic = "force-dynamic";

interface ChatSessionPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
    sessionId: string;
  }>;
}

export async function generateMetadata({ params }: ChatSessionPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `Project Brain | ${slug} | DevOrbyx`,
    description: `Conversation in repository ${repoId}.`,
  };
}

/**
 * Persistent chat session view. The session is scoped to id + repoId + caller
 * userId — cross-user access is indistinguishable from missing (404).
 */
export default async function ChatSessionViewPage({ params }: ChatSessionPageProps) {
  const { slug, repoId, sessionId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/chat/${sessionId}`);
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

  const [chatSession] = await db
    .select({ id: chatSessions.id })
    .from(chatSessions)
    .where(
      and(
        eq(chatSessions.id, sessionId),
        eq(chatSessions.repoId, repoId),
        eq(chatSessions.userId, session.user.id)
      )
    )
    .limit(1);

  if (!chatSession) {
    notFound();
  }

  const history = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.sessionId, chatSession.id))
    .orderBy(asc(chatMessages.createdAt));

  const initialMessages: Message[] = history.map((message) => ({
    id: message.id,
    role: message.role,
    content: message.content,
    createdAt: message.createdAt,
  }));

  return (
    <div className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-3 px-4 py-6 sm:px-6">
      <Link
        href={`/dashboard/${org.slug}/repos/${repoId}/chat`}
        aria-label="Back to chats"
        className="inline-flex w-fit items-center gap-2 min-h-[var(--target)] rounded-md text-ui text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All chats
      </Link>

      <RepoChatView
        orgId={org.id}
        repoId={repo.id}
        repoFullName={repo.fullName}
        userRole={userMembership.role}
        sessionId={sessionId}
        initialMessages={initialMessages}
      />
    </div>
  );
}
