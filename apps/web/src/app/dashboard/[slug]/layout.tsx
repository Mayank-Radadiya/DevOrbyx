import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { NotificationBell } from "@/components/notifications/notification-bell";

/**
 * Workspace Layout (Server Component)
 *
 * Wraps active organization workspace routes (/dashboard/[slug]/*) with:
 * - A persistent top navigation bar housing the workspace brand logo and NotificationBell.
 */
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/95 backdrop-blur-sm supports-backdrop-filter:bg-background/80">
        <div className="mx-auto flex h-14 max-w-(--breakpoint-2xl) items-center justify-between px-4 sm:px-6">
          {/* Brand / Logo */}
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
          >
            <span className="flex size-8 items-center justify-center rounded-lg border border-border/80 bg-card p-1 shadow-xs">
              <Image
                src="/icons/logo.svg"
                alt="DevOrbit Logo"
                width={20}
                height={20}
                priority
                className="drop-shadow-[0_1px_4px_rgba(77,133,255,0.35)]"
              />
            </span>
            <span className="text-sm font-semibold tracking-tight text-foreground">DevOrbit</span>
          </Link>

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
