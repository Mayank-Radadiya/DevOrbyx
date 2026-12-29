"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, ArrowLeft, FlaskConical, Radio, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";

const navItems = [
  { href: "/admin/overview", label: "Platform Telemetry", icon: Activity },
  { href: "/admin/features", label: "Feature Previews", icon: FlaskConical },
  { href: "/status", label: "Public Status Page", icon: Radio },
] as const;

/** Shows the admin console destinations and indicates the current page. */
export function AdminHeader() {
  const pathname = usePathname();

  return (
    <header className="border-b border-hairline bg-bg">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldAlert aria-hidden="true" className="size-5 text-foreground" />
            <span className="text-base font-semibold">DevOrbyx Admin</span>
            <Badge variant="outline">Super admin</Badge>
          </div>
          <Link href="/dashboard" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ArrowLeft aria-hidden="true" className="size-4" />
            Back to App
          </Link>
        </div>

        <nav
          aria-label="Admin navigation"
          className="flex flex-wrap items-center gap-2 border-t border-hairline pt-2"
        >
          {navItems.map(({ href, label, icon: Icon }) => {
            const active =
              pathname === href || (pathname === "/admin" && href === "/admin/overview");
            return (
              <Button
                key={href}
                render={<Link href={href} aria-current={active ? "page" : undefined} />}
                variant={active ? "default" : "ghost"}
                size="sm"
                className="min-h-(--target) forced-colors:[&[aria-current=page]]:border-[Highlight]"
              >
                <Icon aria-hidden="true" className="size-4" />
                {label}
              </Button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
