import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth";
import { ReportIssueButton } from "@/components/feedback/report-issue-dialog";

/**
 * Dashboard Layout (Server Component)
 *
 * Wraps all /dashboard/* pages with a server-side session guard:
 * any unauthenticated access redirects to /sign-in.
 */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in?callbackUrl=/dashboard");
  }

  return (
    <>
      {children}
      <ReportIssueButton />
    </>
  );
}
