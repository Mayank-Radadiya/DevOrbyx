"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { label: "Overview", segment: "" },
  { label: "Issues", segment: "issues" },
  { label: "Runs", segment: "runs" },
  { label: "Remediations", segment: "remediations" },
  { label: "Dependencies", segment: "dependencies" },
  { label: "Chat", segment: "chat" },
  { label: "Ask", segment: "ask" },
  { label: "Code", segment: "code" },
  { label: "Analytics", segment: "analytics" },
  { label: "Secrets", segment: "secrets" },
  { label: "Settings", segment: "settings" },
];

export function RepoSubnav({ slug, repoId }: { slug: string; repoId: string }) {
  const pathname = usePathname();
  const base = `/dashboard/${slug}/repos/${repoId}`;

  return (
    <nav
      aria-label="Repository"
      data-testid="repo-subnav"
      className="flex flex-wrap items-center gap-1 border-b border-border/60 pb-3"
    >
      {LINKS.map(({ label, segment }) => {
        const href = segment ? `${base}/${segment}` : base;
        const active = segment ? pathname.startsWith(`${base}/${segment}`) : pathname === base;
        return (
          <Link
            key={label}
            href={href}
            aria-current={active ? "page" : undefined}
            data-testid={`repo-subnav-${label.toLowerCase()}`}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary",
              active
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
