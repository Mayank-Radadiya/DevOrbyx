import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships } from "@/db";
import { getServerSession } from "@/lib/auth";

/** Applies the existing repository connection page gates to repository inventory routes. */
export async function loadRepositoryWorkspace(slug: string, route: "" | "/connect") {
  const session = await getServerSession();
  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos${route}`);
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

  if (!org) notFound();

  const [membership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!membership) redirect("/dashboard");

  return { org, role: membership.role };
}
