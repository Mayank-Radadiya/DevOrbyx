"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldAlert, Activity, FlaskConical, Radio, ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";

interface AdminHeaderProps {
  user?: {
    name?: string | null;
    email?: string | null;
    avatarUrl?: string | null;
    githubUsername?: string | null;
  };
}

export function AdminHeader({ user: _user }: AdminHeaderProps) {
  const pathname = usePathname();

  const navItems = [
    {
      href: "/admin/overview",
      label: "Platform Telemetry",
      icon: Activity,
      active: pathname === "/admin/overview" || pathname === "/admin",
    },
    {
      href: "/admin/features",
      label: "Feature Previews",
      icon: FlaskConical,
      active: pathname === "/admin/features",
    },
    {
      href: "/status",
      label: "Public Status Page",
      icon: Radio,
      active: pathname === "/status",
    },
  ];

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/80 bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/60">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-8">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-lg bg-red-500/10 text-red-500 ring-1 ring-red-500/20">
              <ShieldAlert className="size-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold tracking-tight text-foreground">DevOrbit Admin</span>
                <Badge
                  variant="destructive"
                  className="px-1.5 py-0 text-[10px] font-mono uppercase tracking-wider"
                >
                  SUPER ADMIN
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground hidden sm:block">
                Platform Telemetry & Infrastructure
              </p>
            </div>
          </div>

          {/* Nav Tabs */}
          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    item.active
                      ? "bg-primary/10 text-primary font-semibold"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  <Icon className="size-3.5" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground bg-muted/40 px-2.5 py-1 rounded-md border border-border/50">
            <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-mono">Live Telemetry</span>
          </div>

          <Link
            href="/dashboard"
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "gap-1.5 text-xs",
            })}
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to App</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
