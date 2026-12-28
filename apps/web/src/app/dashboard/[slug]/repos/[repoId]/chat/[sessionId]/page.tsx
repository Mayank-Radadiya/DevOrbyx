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
    <div className="flex h-full flex-col">
      <div className="border-border/60 flex items-center gap-2 border-b px-4 py-2.5">
        <Link
          href={`/dashboard/${org.slug}/repos/${repoId}/chat`}
          aria-label="Back to chats"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-xs transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          All chats
        </Link>
        <span className="bg-border h-3.5 w-px" />
        <span className="text-muted-foreground truncate text-xs font-medium">{repo.fullName}</span>
      </div>

      <div className="min-h-0 flex-1 p-3 sm:p-5">
        <RepoChatView
          orgId={org.id}
          repoId={repo.id}
          repoFullName={repo.fullName}
          userRole={userMembership.role}
          sessionId={sessionId}
          initialMessages={initialMessages}
        />
      </div>
    </div>
  );
}
