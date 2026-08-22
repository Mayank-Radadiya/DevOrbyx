import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { Header } from "@/components/layout/header";
import { getServerSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Global User Settings Layout (Server Component)
 *
 * Provides a dedicated, tenant-isolated navigation container for individual developer settings.
 * Strictly decoupled from organization-scoped route params ([slug]).
 */
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in?callbackUrl=/settings/profile");
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Top Persistent Global Navigation */}
      <Header />

      {/* Main Settings Body */}
      <main className="flex-1 pb-16">{children}</main>
    </div>
  );
}
