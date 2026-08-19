import type { ReactNode } from "react";
import { Bell } from "lucide-react";
import { NotificationBell } from "@/components/notifications/notification-bell";

/**
 * Workspace Layout (Server Component)
 *
 * Wraps active organization workspace routes (/dashboard/[slug]/*) with:
 * - A persistent top navigation bar housing the workspace brand glyph and NotificationBell.
 */
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/95 backdrop-blur-sm supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex h-14 max-w-screen-2xl items-center justify-between px-4 sm:px-6">
          {/* Brand / Logo */}
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Bell className="size-3.5" aria-hidden="true" />
            </span>
            <span className="text-sm font-semibold tracking-tight text-foreground">DevOrbit</span>
          </div>

          {/* Right-side controls */}
          <div className="flex items-center gap-2">
            <NotificationBell pollingIntervalMs={30000} />
          </div>
        </div>
      </header>

      {/* Workspace Page Content */}
      <div className="flex-1">{children}</div>
    </div>
  );
}
