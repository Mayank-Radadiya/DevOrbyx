import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, orgs } from "@/db";
import { SessionSidebar } from "@/components/repos/session-sidebar";

export const dynamic = "force-dynamic";

interface ChatLayoutProps {
  children: ReactNode;
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

/**
 * Chat shell: stacks history above the conversation on narrow screens.
 * Auth is enforced per page — the layout only resolves the sidebar's org scope.
 */
export default async function ChatLayout({ children, params }: ChatLayoutProps) {
  const { slug, repoId } = await params;

  const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, slug)).limit(1);

  if (!org) {
    notFound();
  }

  return (
    <div className="flex min-w-0 flex-col bg-background md:flex-row">
      <SessionSidebar orgId={org.id} slug={slug} repoId={repoId} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
