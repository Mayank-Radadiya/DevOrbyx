"use client";

import type React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, MessageSquare } from "lucide-react";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { CommandMenuTrigger, openCommandMenu } from "@/components/layout/command-menu";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { UserNav } from "@/components/settings/user-nav";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface HeaderProps {
  className?: string;
  children?: React.ReactNode;
}

const breadcrumbLink = "flex min-h-(--target) min-w-0 items-center gap-2 rounded-md hover:text-primary";

/** Displays workspace context, global search, repository Ask and account controls. */
export function Header({ className, children }: HeaderProps): React.ReactElement {
  const pathname = usePathname() ?? "";
  const [, section, slug, repos, repoId] = pathname.split("/");
  const workspace = section === "dashboard" && slug !== "new" && slug !== "settings" ? slug : undefined;
  const askHref = workspace && repos === "repos" && repoId && repoId !== "connect"
    ? `/dashboard/${workspace}/repos/${repoId}/ask`
    : undefined;

  return (
    <header
      data-testid="app-header"
      className={cn("sticky top-0 z-40 h-14 border-b border-hairline bg-bg text-text", className)}
    >
      <div className="flex h-full min-w-0 items-center justify-between gap-2 px-4 md:px-6 xl:px-8">
        <nav aria-label="Workspace context" className="flex min-w-0 items-center gap-2 text-caption">
          <Link href="/dashboard" className={cn("shrink-0 font-medium", breadcrumbLink)}>
            <Image src="/icons/logo.svg" alt="" width={18} height={18} />
            <span>DevOrbyx</span>
          </Link>
          {workspace && (
            <>
              <ChevronRight aria-hidden="true" className="size-3 shrink-0 text-text-muted" />
              <Link href={`/dashboard/${workspace}`} className={cn("text-text-muted", breadcrumbLink)}>
                <span className="truncate">{workspace}</span>
              </Link>
            </>
          )}
        </nav>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <CommandMenuTrigger />
          {askHref ? (
            <Link href={askHref} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "min-h-(--target)")}>
              <MessageSquare aria-hidden="true" /> Ask
            </Link>
          ) : workspace && (
            <Button variant="ghost" size="sm" className="min-h-(--target)" aria-haspopup="dialog" onClick={() => openCommandMenu("ask")}>
              <MessageSquare aria-hidden="true" /> Ask
            </Button>
          )}
          {children}
          <NotificationBell pollingIntervalMs={30000} className="border-transparent" />
          <ThemeToggle />
          <UserNav />
        </div>
      </div>
    </header>
  );
}
