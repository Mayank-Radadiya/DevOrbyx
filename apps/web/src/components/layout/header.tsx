"use client";

import type React from "react";
import Image from "next/image";
import Link from "next/link";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { CommandMenuTrigger } from "@/components/layout/command-menu";
import { UserNav } from "@/components/settings/user-nav";
import { cn } from "@/lib/utils";

export interface HeaderProps {
  className?: string;
  children?: React.ReactNode;
}

/** Displays the application brand and global workspace controls. */
export function Header({ className, children }: HeaderProps): React.ReactElement {
  return (
    <header
      data-testid="app-header"
      className={cn(
        "sticky top-0 z-40 h-14 border-b border-border bg-background text-foreground",
        className
      )}
    >
      <div className="flex h-full min-w-0 items-center justify-between gap-3 px-4 md:px-6">
        {/* Brand / Logo */}
        <div className="flex min-w-0 items-center">
          <Link
            href="/dashboard"
            className="flex min-w-0 items-center gap-2 rounded-md hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface p-1">
              <Image
                src="/icons/logo.svg"
                alt=""
                width={20}
                height={20}
                priority
                style={{ width: "auto", height: "auto" }}
              />
            </span>
            <span className="truncate text-sm font-semibold">DevOrbyx</span>
          </Link>
        </div>

        {/* Right-side Controls & Search Trigger */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <CommandMenuTrigger />
          {children}
          <NotificationBell pollingIntervalMs={30000} className="border-input" />
          <UserNav />
        </div>
      </div>
    </header>
  );
}
