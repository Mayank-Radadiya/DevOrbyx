import type { Metadata } from "next";
import Link from "next/link";

type DashboardSlugPageProps = {
  params: Promise<{
    slug: string;
  }>;
};

export async function generateMetadata({ params }: DashboardSlugPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `${slug} | DevOrbit Dashboard`,
    description: `Workspace overview for ${slug} on DevOrbit.`,
  };
}

export default async function OrgDashboardPage({ params }: DashboardSlugPageProps) {
  const { slug } = await params;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
      <div className="max-w-md space-y-4">
        <h1 className="text-3xl font-bold tracking-tight">Organization Workspace</h1>
        <p className="text-muted-foreground">
          Welcome to the workspace for{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-sm font-semibold">
            {slug}
          </code>
        </p>
        <Link
          href={`/dashboard/${slug}/repos/connect`}
          className="inline-block rounded-lg bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90"
        >
          Connect new Repo
        </Link>
      </div>
    </div>
  );
}
