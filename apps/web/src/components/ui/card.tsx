"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import type React from "react";
import { cn } from "@/lib/utils";

/** Styles shared card surfaces. */
export const cardVariants = cva("rounded-xl border border-hairline text-text", {
  defaultVariants: {
    variant: "default",
  },
  variants: {
    variant: {
      default: "bg-surface-raised shadow-[var(--shadow-card)]",
      outline: "bg-bg",
      ghost: "border-transparent bg-transparent",
    },
  },
});

export type CardProps = React.ComponentProps<"div"> &
  VariantProps<typeof cardVariants> & {
    render?: useRender.ComponentProps<"div">["render"];
  };

/** Renders the card surface with a selectable visual variant. */
export function Card({ className, variant, render, ...props }: CardProps): React.ReactElement {
  const defaultProps = {
    className: cn(cardVariants({ variant }), className),
    "data-slot": "card",
  };
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(defaultProps, props),
    render,
  });
}

export function CardHeader({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div
      className={cn("flex flex-col gap-y-1.5 p-6", className)}
      data-slot="card-header"
      {...props}
    />
  );
}

/** Labels the card content. */
export function CardTitle({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div
      className={cn("font-medium leading-none tracking-tight", className)}
      data-slot="card-title"
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div
      className={cn("text-sm text-muted-foreground", className)}
      data-slot="card-description"
      {...props}
    />
  );
}

export function CardContent({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return <div className={cn("p-6 pt-0", className)} data-slot="card-content" {...props} />;
}

export function CardFooter({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div
      className={cn("flex items-center p-6 pt-0", className)}
      data-slot="card-footer"
      {...props}
    />
  );
}
