import Link from "next/link";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/ui/empty-state";

/** Offers a new saved conversation and a link to the one-off question screen. */
export function ChatWelcomeView({
  slug,
  repoId,
  action,
  header,
}: {
  slug: string;
  repoId: string;
  action: ReactNode;
  header: ReactNode;
}) {
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-5xl gap-5 px-4 py-6 sm:px-6">
      {header}
      <EmptyState
        className="min-h-56 rounded-[var(--radius-panel)] border border-hairline bg-panel px-4 py-8"
        title="Start a conversation"
        description="Start a new chat or pick up a saved conversation from your history."
        action={action}
      />
      <Link
        href={`/dashboard/${slug}/repos/${repoId}/ask`}
        className="inline-flex min-h-[var(--target)] w-fit items-center rounded-md text-ui text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Ask a one-off question
      </Link>
    </div>
  );
}
