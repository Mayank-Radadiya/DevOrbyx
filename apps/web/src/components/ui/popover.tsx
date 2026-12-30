"use client";

import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import type React from "react";
import { cn } from "@/lib/utils";

export const Popover: typeof PopoverPrimitive.Root = PopoverPrimitive.Root;

export function PopoverTrigger(props: PopoverPrimitive.Trigger.Props): React.ReactElement {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

export function PopoverPortal(props: PopoverPrimitive.Portal.Props): React.ReactElement {
  return <PopoverPrimitive.Portal data-slot="popover-portal" {...props} />;
}

export function PopoverPositioner({
  className,
  sideOffset = 8,
  ...props
}: PopoverPrimitive.Positioner.Props): React.ReactElement {
  return (
    <PopoverPrimitive.Positioner
      sideOffset={sideOffset}
      className={cn("z-50 outline-none", className)}
      data-slot="popover-positioner"
      {...props}
    />
  );
}

/** Renders the floating popover surface. */
export function PopoverPopup({
  className,
  children,
  ...props
}: PopoverPrimitive.Popup.Props): React.ReactElement {
  return (
    <PopoverPrimitive.Popup
      className={cn(
        "z-50 w-72 rounded-xl border border-hairline bg-surface-raised p-4 text-popover-foreground shadow-[var(--shadow-float)] outline-none",
        "transition-[scale,opacity] duration-(--duration-menu) ease-(--ease-enter) data-ending-style:ease-(--ease-exit) data-ending-style:opacity-0 data-ending-style:scale-95 data-starting-style:opacity-0 data-starting-style:scale-95",
        className
      )}
      data-slot="popover-popup"
      {...props}
    >
      {children}
    </PopoverPrimitive.Popup>
  );
}

export function PopoverContent({
  className,
  children,
  sideOffset = 8,
  align = "end",
  side = "bottom",
  ...props
}: PopoverPrimitive.Popup.Props & {
  sideOffset?: number;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom" | "left" | "right";
}): React.ReactElement {
  return (
    <PopoverPortal>
      <PopoverPositioner sideOffset={sideOffset} align={align} side={side}>
        <PopoverPopup className={className} {...props}>
          {children}
        </PopoverPopup>
      </PopoverPositioner>
    </PopoverPortal>
  );
}

export function PopoverClose(props: PopoverPrimitive.Close.Props): React.ReactElement {
  return <PopoverPrimitive.Close data-slot="popover-close" {...props} />;
}

export function PopoverTitle({
  className,
  ...props
}: PopoverPrimitive.Title.Props): React.ReactElement {
  return (
    <PopoverPrimitive.Title
      className={cn("font-semibold text-foreground text-sm", className)}
      data-slot="popover-title"
      {...props}
    />
  );
}

export function PopoverDescription({
  className,
  ...props
}: PopoverPrimitive.Description.Props): React.ReactElement {
  return (
    <PopoverPrimitive.Description
      className={cn("text-muted-foreground text-xs", className)}
      data-slot="popover-description"
      {...props}
    />
  );
}
