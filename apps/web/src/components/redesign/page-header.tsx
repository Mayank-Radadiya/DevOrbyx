import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface PageHeaderProps {
  title: ReactNode;
  breadcrumb?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/** Gives a page one primary heading, optional context and a trailing action. */
export function PageHeader({ title, breadcrumb, description, action, className }: PageHeaderProps) {
  return (
    <header className={cn("grid min-w-0 gap-3 border-b border-hairline pb-4", className)}>
      {breadcrumb && <nav aria-label="Breadcrumb">{breadcrumb}</nav>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h1 className="font-sans text-display font-medium tracking-display text-text wrap-anywhere">{title}</h1>
          {description && <p className="max-w-prose text-ui text-text-muted">{description}</p>}
        </div>
        {action && <div className="min-w-0">{action}</div>}
      </div>
    </header>
  );
}
