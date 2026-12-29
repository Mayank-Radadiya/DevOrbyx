import Link from "next/link";
import { BookOpen, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { docsUrl } from "@/lib/docs-url";

export interface FooterProps {
  className?: string;
}

/** Links to documentation and product information from the workspace. */
export function Footer({ className }: FooterProps) {
  return (
    <footer
      data-testid="dashboard-footer"
      className={cn("border-t border-hairline bg-bg p-4 md:px-6 xl:px-8", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium text-text">DevOrbyx</span>
          <span>© {new Date().getFullYear()} All rights reserved.</span>

        </div>

        <nav aria-label="Footer Navigation" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <a
            href={docsUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="footer-docs-link"
            className="inline-flex items-center gap-1 rounded-md font-medium text-foreground hover:text-primary hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <BookOpen aria-hidden="true" className="size-3.5" />
            <span>Documentation</span>
            <ExternalLink aria-hidden="true" className="size-3" />
          </a>
          <Link
            href="/developers/api"
            className="rounded-md hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            API Reference
          </Link>
          <Link
            href="/status"
            className="rounded-md hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            Status
          </Link>
          <Link
            href="/legal/privacy"
            className="rounded-md hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            Privacy
          </Link>
          <Link
            href="/legal/terms"
            className="rounded-md hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            Terms
          </Link>
        </nav>
      </div>
    </footer>
  );
}

export const DashboardFooter = Footer;
