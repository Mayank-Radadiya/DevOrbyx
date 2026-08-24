import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships } from "@/db";
import { getServerSession } from "@/lib/auth";
import { OrgOverviewView } from "@/components/dashboard/org-overview-view";
import { Building2 } from "lucide-react";

export const dynamic = "force-dynamic";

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
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}`);
  }

  const [org] = await db
    .select({ id: orgs.id, name: orgs.name })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) notFound();

  const [membership] = await db
    .select({ id: orgMemberships.id })
    .from(orgMemberships)
    .where(
      and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id))
    )
    .limit(1);

  if (!membership) redirect("/dashboard");

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-6">
      <div className="flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Building2 className="size-5" />
        </span>
        <div>
          <h1 className="text-xl font-semibold tracking-tight" data-testid="overview-org-name">
            {org.name}
          </h1>
          <p className="text-sm text-muted-foreground">Workspace overview</p>
        </div>
      </div>

      <OrgOverviewView orgId={org.id} slug={slug} />
    </div>
  );
}
