"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { XIcon } from "lucide-react";
import type React from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export const Sheet: typeof DialogPrimitive.Root = DialogPrimitive.Root;

export function SheetTrigger(props: DialogPrimitive.Trigger.Props): React.ReactElement {
  return <DialogPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

export function SheetClose(props: DialogPrimitive.Close.Props): React.ReactElement {
  return <DialogPrimitive.Close data-slot="sheet-close" {...props} />;
}

const sheetSideClasses = {
  left: "inset-y-0 start-0 h-full w-[85vw] max-w-xs border-e data-starting-style:-translate-x-full data-ending-style:-translate-x-full",
  right:
    "inset-y-0 end-0 h-full w-[85vw] max-w-xs border-s data-starting-style:translate-x-full data-ending-style:translate-x-full",
} as const;

/** Renders the drawer surface and optional close control. */
export function SheetContent({
  className,
  children,
  showCloseButton = true,
  side = "left",
  closeProps,
  portalProps,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean;
  side?: keyof typeof sheetSideClasses;
  closeProps?: DialogPrimitive.Close.Props;
  portalProps?: DialogPrimitive.Portal.Props;
}): React.ReactElement {
  return (
    <DialogPrimitive.Portal {...portalProps}>
      <DialogPrimitive.Backdrop
        className="fixed inset-0 z-50 bg-scrim transition-opacity duration-(--duration-dialog) ease-(--ease-enter) data-ending-style:ease-(--ease-exit) data-ending-style:opacity-0 data-starting-style:opacity-0"
        data-slot="sheet-backdrop"
      />
      <DialogPrimitive.Popup
        className={cn(
          "fixed z-50 flex flex-col gap-2 overflow-y-auto border-hairline bg-panel p-4 shadow-[var(--shadow-float)] outline-none transition-transform duration-(--duration-dialog) ease-(--ease-enter) data-ending-style:ease-(--ease-exit) will-change-transform",
          sheetSideClasses[side],
          className
        )}
        data-slot="sheet-content"
        data-side={side}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            aria-label="Close"
            className="absolute inset-e-2 top-2"
            render={<Button size="icon" variant="ghost" />}
            {...closeProps}
          >
            <XIcon />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  );
}

export function SheetHeader({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">): React.ReactElement {
  const defaultProps = {
    className: cn("flex flex-col gap-1 pe-8", className),
    "data-slot": "sheet-header",
  };

  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(defaultProps, props),
    render,
  });
}

export function SheetFooter({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">): React.ReactElement {
  const defaultProps = {
    className: cn("flex flex-col gap-1 pt-2", className),
    "data-slot": "sheet-footer",
  };

  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(defaultProps, props),
    render,
  });
}

/** Names the drawer. */
export function SheetTitle({
  className,
  ...props
}: DialogPrimitive.Title.Props): React.ReactElement {
  return (
    <DialogPrimitive.Title
      className={cn("font-heading font-medium text-body leading-none", className)}
      data-slot="sheet-title"
      {...props}
    />
  );
}

export function SheetDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props): React.ReactElement {
  return (
    <DialogPrimitive.Description
      className={cn("text-muted-foreground text-sm", className)}
      data-slot="sheet-description"
      {...props}
    />
  );
}

export { DialogPrimitive as SheetPrimitive };
