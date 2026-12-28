import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface EmptyStateProps extends Omit<ComponentProps<"div">, "title" | "children"> {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  heading?: "h2" | "h3" | "h4";
}

/** Explains what belongs in an empty view and offers its creation action. */
export function EmptyState({
  title,
  description,
  action,
  heading: Heading = "h2",
  className,
  ...props
}: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex min-w-0 flex-col items-center gap-2 px-4 py-8 text-center wrap-anywhere",
        className
      )}
      {...props}
    >
      <Heading className="text-base font-semibold text-foreground">{title}</Heading>
      {description && <p className="max-w-prose text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
