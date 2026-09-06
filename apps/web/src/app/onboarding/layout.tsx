import type { Metadata } from "next";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Get Started | DevOrbit",
  description: "Create your organization, connect GitHub, and pick a plan.",
};

export const dynamic = "force-dynamic";

/**
 * Onboarding Layout (Server Component, Task 170)
 *
 * Full-screen self-serve wizard shell: no app sidebar/nav.
 * Server-side session guard — unauthenticated access redirects to /sign-in.
 * Orphaned-user protection lives here + in page.tsx (membership lookup):
 * users without an org stay in the wizard; users with a completed org
 * are redirected out to their dashboard.
 */
export default async function OnboardingLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in?callbackUrl=/onboarding");
  }

  return <>{children}</>;
}
