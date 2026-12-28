import Link from "next/link";
import { BookOpen, ExternalLink, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

export interface FooterProps {
  className?: string;
}

export function Footer({ className }: FooterProps) {
  const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";

  return (
    <footer
      data-testid="dashboard-footer"
      className={cn("border-t border-border/50 bg-background/60 px-4 py-4 sm:px-6", className)}
    >
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 sm:flex-row text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-foreground">DevOrbyx</span>
          <span>© {new Date().getFullYear()} All rights reserved.</span>
          <span className="hidden sm:inline text-border">·</span>
          <span className="hidden sm:inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="size-3.5" />
            Zero-retention sandboxes active
          </span>
        </div>

        <nav aria-label="Footer Navigation" className="flex flex-wrap items-center gap-4 sm:gap-6">
          <a
            href={docsUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="footer-docs-link"
            className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary transition-colors"
          >
            <BookOpen className="size-3.5 opacity-70" />
            <span>Documentation</span>
            <ExternalLink className="size-3 opacity-60" />
          </a>
          <Link href="/developers/api" className="hover:text-foreground transition-colors">
            API Reference
          </Link>
          <Link href="/status" className="hover:text-foreground transition-colors">
            Status
          </Link>
          <Link href="/legal/privacy" className="hover:text-foreground transition-colors">
            Privacy
          </Link>
          <Link href="/legal/terms" className="hover:text-foreground transition-colors">
            Terms
          </Link>
        </nav>
      </div>
    </footer>
  );
}

export const DashboardFooter = Footer;
