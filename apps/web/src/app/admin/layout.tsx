import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { getServerSession } from "@/lib/auth";
import { AdminHeader } from "@/components/admin/admin-header";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Super-Admin Console | DevOrbit",
  description: "Internal platform operations and system health dashboard.",
};

/**
 * Super-Admin Root Layout Guard (Task 101).
 *
 * Zero-Trust Security Gate:
 * 1. Checks current authenticated user session. If missing -> redirects to /sign-in.
 * 2. Queries PostgreSQL users table for authoritative `isSuperAdmin` boolean.
 * 3. If `isSuperAdmin !== true` -> immediately throws notFound() (404) to make
 *    admin routes completely undiscoverable to non-admin users.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in?callbackUrl=/admin/overview");
  }

  // Zero-Trust: verify against authoritative PostgreSQL database row
  const [dbUser] = await db
    .select({ isSuperAdmin: users.isSuperAdmin })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  if (!dbUser || !dbUser.isSuperAdmin) {
    notFound();
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <AdminHeader user={session.user} />
      <main className="flex-1 px-4 py-8 sm:px-8">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
