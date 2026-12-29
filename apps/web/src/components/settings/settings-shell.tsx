"use client";

import { useId, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

export interface SettingsGroup {
  label: string;
  items: readonly { label: string; href: string }[];
}

interface SettingsShellProps {
  groups: readonly SettingsGroup[];
  activeHref: string;
  children: ReactNode;
  label?: string;
  className?: string;
}

/** Pairs a grouped settings rail with the same destinations in a native mobile picker. */
export function SettingsShell({
  groups, activeHref, children, label = "Settings navigation", className,
}: SettingsShellProps) {
  const router = useRouter();
  const pickerId = useId();
  const populatedGroups = groups.filter(({ items }) => items.length > 0);
  const hasActive = populatedGroups.some(({ items }) => items.some(({ href }) => href === activeHref));

  return (
    <div className={cn("grid min-w-0 gap-4 md:grid-cols-[11rem_minmax(0,1fr)] md:gap-6 xl:grid-cols-[13rem_minmax(0,1fr)]", className)}>
      {populatedGroups.length > 0 && (
        <nav aria-label={label} className="min-w-0">
          <div className="grid gap-1 md:hidden">
            <label htmlFor={pickerId} className="text-caption font-medium">{label}</label>
            <select
              id={pickerId}
              value={hasActive ? activeHref : ""}
              onChange={(event) => router.push(event.currentTarget.value)}
              className="min-h-(--target) w-full rounded-md border border-border-control bg-bg px-3 text-body text-text"
            >
              {!hasActive && <option value="" disabled>Choose a settings page</option>}
              {populatedGroups.map(({ label, items }) => (
                <optgroup key={label} label={label}>
                  {items.map(({ href, label }) => <option key={href} value={href}>{label}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="hidden space-y-4 border-e border-hairline pe-3 md:block">
            {populatedGroups.map(({ label, items }) => (
              <div key={label}>
                <p className="px-2 pb-1 text-meta font-medium text-text-muted">{label}</p>
                <ul>
                  {items.map(({ href, label }) => (
                    <li key={href}>
                      <Link
                        href={href}
                        aria-current={href === activeHref ? "page" : undefined}
                        className="flex min-h-(--target) items-center rounded-md px-2 text-caption font-medium text-text-muted wrap-anywhere hover:bg-surface-hover hover:text-text aria-[current=page]:bg-tint-accent aria-[current=page]:text-primary"
                      >
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>
      )}
      <div className={cn("min-w-0", !populatedGroups.length && "md:col-span-2")}>{children}</div>
    </div>
  );
}
