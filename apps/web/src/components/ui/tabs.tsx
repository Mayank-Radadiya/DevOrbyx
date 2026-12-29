"use client";

import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { cn } from "@/lib/utils";

/** Groups tab triggers and panels by value, with controlled or default selection. */
export const Tabs = BaseTabs.Root;

/** Labels a roving tab list. Arrow keys activate the focused tab by default. */
export function TabsList({ className, ...props }: BaseTabs.List.Props) {
  return (
    <BaseTabs.List
      data-slot="tabs-list"
      activateOnFocus
      className={cn(
        "flex max-w-full gap-1 overflow-auto rounded-lg bg-segmented-track p-1 data-[orientation=vertical]:flex-col",
        className
      )}
      {...props}
    />
  );
}

/** Selects the associated panel and exposes selection independently of focus. */
export function TabsTrigger({ className, ...props }: BaseTabs.Tab.Props) {
  return (
    <BaseTabs.Tab
      data-slot="tabs-trigger"
      className={cn(
        "shrink-0 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground data-active:bg-surface-raised data-active:text-primary data-active:shadow-[var(--shadow-card)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        className
      )}
      {...props}
    />
  );
}

/** Displays the content labelled by its matching tab. */
export function TabsContent({ className, ...props }: BaseTabs.Panel.Props) {
  return (
    <BaseTabs.Panel
      data-slot="tabs-content"
      className={cn(
        "min-w-0 pt-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
      {...props}
    />
  );
}
