"use client";

import { cva, type VariantProps } from "class-variance-authority";
import type React from "react";
import { cn } from "@/lib/utils";

// Uses the --sidebar* tokens already defined in globals.css.
// ponytail: static layout sidebar only — no collapsible/rail state; add when
// the app actually ships navigation.

export const sidebarContentVariants = cva("flex flex-col gap-1 p-3", {
  variants: {},
});

export function Sidebar({
  className,
  ...props
}: React.ComponentProps<"aside">): React.ReactElement {
  return (
    <aside
      className={cn(
        "inset-y-0 left-0 flex w-64 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground",
        className
      )}
      data-slot="sidebar"
      {...props}
    />
  );
}

export function SidebarHeader({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div
      className={cn("flex items-center gap-2 border-b border-sidebar-border px-4 py-3", className)}
      data-slot="sidebar-header"
      {...props}
    />
  );
}

export function SidebarContent({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div
      className={cn("flex flex-1 flex-col gap-1 overflow-y-auto p-3", className)}
      data-slot="sidebar-content"
      {...props}
    />
  );
}

export function SidebarGroup({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div className={cn("flex flex-col gap-1", className)} data-slot="sidebar-group" {...props} />
  );
}

export function SidebarGroupLabel({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div
      className={cn("px-2 py-1.5 text-xs font-medium text-sidebar-foreground/60", className)}
      data-slot="sidebar-group-label"
      {...props}
    />
  );
}

export function SidebarMenu({
  className,
  ...props
}: React.ComponentProps<"nav">): React.ReactElement {
  return (
    <nav className={cn("flex flex-col gap-1", className)} data-slot="sidebar-menu" {...props} />
  );
}

export function SidebarMenuItem({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return <div className={cn("relative", className)} data-slot="sidebar-menu-item" {...props} />;
}

export type SidebarMenuButtonProps = React.ComponentProps<"a"> &
  VariantProps<typeof sidebarMenuButtonVariants> & {
    isActive?: boolean;
  };

export const sidebarMenuButtonVariants = cva(
  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium outline-none transition-colors [&_svg]:size-4 [&_svg]:shrink-0",
  {
    defaultVariants: {
      size: "default",
    },
    variants: {
      size: {
        default: "h-9",
        sm: "h-8",
        lg: "h-10",
      },
    },
  }
);

export function SidebarMenuButton({
  className,
  isActive,
  ...props
}: SidebarMenuButtonProps): React.ReactElement {
  return (
    <a
      aria-current={isActive ? "page" : undefined}
      className={cn(
        sidebarMenuButtonVariants(),
        isActive
          ? "bg-sidebar-accent text-sidebar-accent-foreground"
          : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
        className
      )}
      data-active={isActive ? true : undefined}
      data-slot="sidebar-menu-button"
      {...props}
    />
  );
}

export function SidebarFooter({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div
      className={cn("mt-auto border-t border-sidebar-border p-3", className)}
      data-slot="sidebar-footer"
      {...props}
    />
  );
}

export function SidebarInset({
  className,
  ...props
}: React.ComponentProps<"main">): React.ReactElement {
  return (
    <main
      className={cn("flex min-w-0 flex-1 flex-col", className)}
      data-slot="sidebar-inset"
      {...props}
    />
  );
}
