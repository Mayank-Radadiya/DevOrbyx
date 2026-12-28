import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { WelcomeNameOrgForm } from "@/components/orgs/welcome-name-org-form";

export const dynamic = "force-dynamic";

interface WelcomePageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: WelcomePageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Welcome | ${slug} | DevOrbyx`,
    description: "Name your new DevOrbyx organization provisioned from GitHub.",
  };
}

/**
 * Post-Marketplace-install landing page: prompts the installing owner to name
 * the freshly provisioned organization before continuing to repo connection.
 */
export default async function WelcomePage({ params }: WelcomePageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/welcome`);
  }

  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
      githubInstallationId: orgs.githubInstallationId,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  const [membership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!membership) {
    redirect("/dashboard");
  }

  const currentUserRole = membership.role as OrgRole;
  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";

  return (
    <div className="flex min-h-svh items-center justify-center bg-zinc-50 px-4 py-12 dark:bg-[#0a0b10]">
      <div className="w-full max-w-xl rounded-3xl border border-zinc-200/80 bg-white/90 p-6 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.06)] backdrop-blur-2xl sm:p-10 dark:border-white/10 dark:bg-[#0a0b10]/95">
        <WelcomeNameOrgForm
          orgId={org.id}
          orgSlug={org.slug}
          initialName={org.name}
          canManage={canManage}
        />
      </div>
    </div>
  );
}
