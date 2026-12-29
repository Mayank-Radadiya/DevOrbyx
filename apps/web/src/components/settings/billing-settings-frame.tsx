import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

const linkClass =
  "rounded-md underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Places a billing settings screen inside the inherited workspace landmark. */
export function BillingSettingsFrame({
  title,
  description,
  breadcrumb,
  children,
}: {
  title: string;
  description?: string;
  breadcrumb?: { org: { slug: string; name: string }; current: string };
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-6 px-4 py-6 sm:p-8">
      <header className="space-y-2 border-b border-border pb-4">
        {breadcrumb && (
          <nav aria-label="Breadcrumb">
            <ol className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <li className="min-w-0 wrap-anywhere">
                <Link href={`/dashboard/${breadcrumb.org.slug}`} className={linkClass}>
                  {breadcrumb.org.name}
                </Link>
              </li>
              <li className="flex items-center gap-2">
                <ChevronRight aria-hidden="true" className="size-3.5" />
                <Link href={`/dashboard/${breadcrumb.org.slug}/settings`} className={linkClass}>
                  Settings
                </Link>
              </li>
              <li className="flex items-center gap-2">
                <ChevronRight aria-hidden="true" className="size-3.5" />
                <span aria-current="page" className="font-medium text-foreground">
                  {breadcrumb.current}
                </span>
              </li>
            </ol>
          </nav>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-display">
          {title}
        </h1>
        {description && <p className="max-w-prose text-sm text-muted-foreground">{description}</p>}
      </header>
      {children}
    </div>
  );
}
