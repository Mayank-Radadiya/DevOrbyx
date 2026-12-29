import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Header } from "@/components/layout/header";
import { Sidebar } from "@/components/layout/sidebar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { Footer } from "@/components/layout/footer";
import { OnboardingView } from "@/components/onboarding/onboarding-view";

export const dynamic = "force-dynamic";

interface WorkspaceLayoutProps {
  children: ReactNode;
  params: Promise<{
    slug: string;
  }>;
}

/**
 * Workspace Layout (Server Component)
 *
 * Wraps active organization workspace routes (/dashboard/[slug]/*) with:
 * - Onboarding enforcement: If org.onboardingCompleted is false, automatically renders the
 *   Onboarding Stepper UI preventing un-onboarded access to the full dashboard.
 * - Responsive navigation shell once onboarding is completed: MobileNav header (hamburger +
 *   Sheet drawer) below the `md` breakpoint, desktop Header above it, and a desktop-only
 *   Sidebar with workspace navigation on `md` screens and up.
 */
export default async function WorkspaceLayout({ children, params }: WorkspaceLayoutProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
      githubInstallationId: orgs.githubInstallationId,
      onboardingCompleted: orgs.onboardingCompleted,
      createdAt: orgs.createdAt,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Fetch user's membership & role
  const [userMembership] = await db
    .select({
      role: orgMemberships.role,
    })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  const currentUserRole = userMembership.role as OrgRole;

  // Orgs the user belongs to (powers the sidebar switcher)
  const memberOrgs = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug })
    .from(orgMemberships)
    .innerJoin(orgs, eq(orgMemberships.orgId, orgs.id))
    .where(eq(orgMemberships.userId, session.user.id));

  // 3. If onboarding is not completed, enforce Onboarding UI
  if (!org.onboardingCompleted) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <OnboardingView
          org={{
            id: org.id,
            name: org.name,
            slug: org.slug,
            githubInstallationId: org.githubInstallationId,
            onboardingCompleted: org.onboardingCompleted,
          }}
          userRole={currentUserRole}
        />
      </div>
    );
  }

  // 4. Onboarded workspace layout (responsive navigation shell)
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <a
        href="#workspace-content"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:start-4 focus-visible:top-2 focus-visible:z-50 focus-visible:rounded-md focus-visible:bg-primary focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:font-medium focus-visible:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        Skip to main content
      </a>
      <MobileNav orgSlug={slug} orgName={org.name} />
      <Header className="max-md:hidden" />
      {/* Workspace Page Content */}
      <div className="flex min-w-0 flex-1">
        <Sidebar orgSlug={slug} orgName={org.name} orgs={memberOrgs} />
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <div id="workspace-content" tabIndex={-1} className="min-w-0 flex-1 scroll-mt-14">
            {children}
          </div>
          <Footer />
        </div>
      </div>
    </div>
  );
}
