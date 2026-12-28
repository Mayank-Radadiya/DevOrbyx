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

export function Header({ className, children }: HeaderProps): React.ReactElement {
  return (
    <header
      data-testid="app-header"
      className={cn(
        "sticky top-0 z-50 w-full border-b border-border/60 bg-background/95 backdrop-blur-sm supports-backdrop-filter:bg-background/80",
        className
      )}
    >
      <div className="mx-auto flex h-14 max-w-(--breakpoint-2xl) items-center justify-between px-4 sm:px-6">
        {/* Brand / Logo */}
        <div className="flex items-center gap-6">
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
          >
            <span className="flex size-8 items-center justify-center rounded-lg border border-border/80 bg-card p-1 shadow-xs">
              <Image
                src="/icons/logo.svg"
                alt="DevOrbyx Logo"
                width={20}
                height={20}
                priority
                className="drop-shadow-[0_1px_4px_rgba(77,133,255,0.35)]"
                style={{ width: "auto", height: "auto" }}
              />
            </span>
            <span className="text-sm font-semibold tracking-tight text-foreground">DevOrbyx</span>
          </Link>
        </div>

        {/* Right-side Controls & Search Trigger */}
        <div className="flex items-center gap-2 sm:gap-3">
          <CommandMenuTrigger />
          {children}
          <NotificationBell pollingIntervalMs={30000} />
          <UserNav />
        </div>
      </div>
    </header>
  );
}
