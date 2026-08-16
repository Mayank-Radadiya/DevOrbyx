"use client";

import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import type React from "react";
import { cn } from "@/lib/utils";

export const DropdownMenu: typeof MenuPrimitive.Root = MenuPrimitive.Root;

export const DropdownMenuTrigger: typeof MenuPrimitive.Trigger = MenuPrimitive.Trigger;

export const DropdownMenuGroup: typeof MenuPrimitive.Group = MenuPrimitive.Group;

export const DropdownMenuGroupLabel: typeof MenuPrimitive.GroupLabel = MenuPrimitive.GroupLabel;

export const DropdownMenuPortal: typeof MenuPrimitive.Portal = MenuPrimitive.Portal;

export const DropdownMenuSeparator: typeof MenuPrimitive.Separator = MenuPrimitive.Separator;

export function DropdownMenuContent({
  className,
  ...props
}: MenuPrimitive.Positioner.Props): React.ReactElement {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        // ponytail: mt-1 approximates shadcn's sideOffset=4.
        className="outline-none"
        {...props}
      >
        <MenuPrimitive.Popup
          className={cn(
            "z-50 mt-1 min-w-44 max-w-xs overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground p-1 shadow-md outline-none transition-[opacity,transform,scale] duration-150 ease-out data-starting-style:opacity-0 data-starting-style:scale-98 data-ending-style:opacity-0 data-ending-style:scale-98",
            className
          )}
          data-slot="dropdown-menu-content"
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

export function DropdownMenuItem({
  className,
  ...props
}: MenuPrimitive.Item.Props): React.ReactElement {
  return (
    <MenuPrimitive.Item
      className={cn(
        "relative flex w-full cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-popover-foreground outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50",
        "[&_svg]:size-4 [&_svg]:shrink-0",
        className
      )}
      data-slot="dropdown-menu-item"
      {...props}
    />
  );
}
