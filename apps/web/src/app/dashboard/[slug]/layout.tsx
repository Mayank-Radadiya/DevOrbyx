import type { ReactNode } from "react";
import { Header } from "@/components/layout/header";

/**
 * Workspace Layout (Server Component)
 *
 * Wraps active organization workspace routes (/dashboard/[slug]/*) with:
 * - A persistent top navigation bar housing the workspace brand logo, CommandMenu trigger, and NotificationBell.
 */
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      {/* Workspace Page Content */}
      <div className="flex-1">{children}</div>
    </div>
  );
}
