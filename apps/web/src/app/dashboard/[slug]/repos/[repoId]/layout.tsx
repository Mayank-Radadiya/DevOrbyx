import type { ReactNode } from "react";
import { RepoSubnav } from "@/components/repos/repo-subnav";

export const dynamic = "force-dynamic";

interface RepoLayoutProps {
  children: ReactNode;
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

/** Shared repository sub-navigation strip above all repo pages. */
export default async function RepoLayout({ children, params }: RepoLayoutProps) {
  const { slug, repoId } = await params;

  return (
    <>
      <div className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-8">
        <RepoSubnav slug={slug} repoId={repoId} />
      </div>
      {children}
    </>
  );
}
