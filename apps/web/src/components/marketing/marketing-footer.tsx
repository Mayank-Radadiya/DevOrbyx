import Image from "next/image";
import Link from "next/link";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";

interface MarketingFooterProps {
  className?: string;
}

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";

const FOOTER_SECTIONS = [
  {
    title: "Product",
    links: [
      { label: "AI Code Reviews", href: "/#features" },
      { label: "Security Guardrails", href: "/#features" },
      { label: "Telemetry & Analytics", href: "/#features" },
      { label: "Pricing & Quotas", href: "/pricing" },
      { label: "System Status", href: "/status" },
    ],
  },
  {
    title: "Developers",
    links: [
      { label: "Documentation", href: docsUrl, external: true },
      { label: "REST API Reference", href: "/developers/api" },
      { label: "OpenAPI Specification", href: "/openapi.yaml", external: true },
      { label: "Personal Access Tokens", href: "/settings/tokens" },
      { label: "Health Endpoints", href: "/api/health" },
    ],
  },
  {
    title: "Platform",
    links: [
      { label: "Architecture", href: "/#architecture" },
      { label: "How It Works", href: "/#how-it-works" },
      { label: "Enterprise Security", href: "/pricing" },
      { label: "GitHub App", href: "https://github.com", external: true },
    ],
  },
  {
    title: "Legal & Trust",
    links: [
      { label: "Terms of Service", href: "/legal/terms" },
      { label: "Privacy Policy", href: "/legal/privacy" },
      { label: "Security Guardrails", href: "/#features" },
      { label: "Compliance & SOC2", href: "/pricing" },
    ],
  },
];

const focusRing =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const footerLink = cn("rounded-sm transition-colors hover:text-foreground", focusRing);

/** Renders public product, developer, platform and legal links. */
export function MarketingFooter({ className }: MarketingFooterProps) {
  return (
    <footer
      data-testid="marketing-footer"
      className={cn("border-t border-border bg-card/30 text-foreground", className)}
    >
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-3 lg:grid-cols-6 xl:gap-12">
          {/* Brand Column */}
          <div className="col-span-2 space-y-4">
            <Link href="/" className={cn("inline-flex items-center gap-2.5 rounded-lg", focusRing)}>
              <span className="flex size-8 items-center justify-center rounded-lg border border-border bg-card p-1 shadow-xs">
                <Image
                  src="/icons/logo.svg"
                  alt=""
                  width={20}
                  height={20}
                  priority
                  style={{ width: "auto", height: "auto" }}
                />
              </span>
              <span className="text-base font-bold tracking-tight text-foreground font-sans">
                DevOrbyx
              </span>
            </Link>
            <p className="text-sm text-muted-foreground max-w-sm leading-relaxed">
              Autonomous AI software engineering platform. Accelerate pull request reviews, enforce
              zero-trust security guardrails, and track engineering velocity with zero friction.
            </p>
            <div className="pt-2">
              <Link
                href="/status"
                className={cn(
                  "inline-flex items-center gap-2 rounded-full border border-success bg-surface px-3 py-1 text-xs font-medium text-success transition-colors hover:bg-background",
                  focusRing
                )}
              >
                <span aria-hidden="true" className="relative flex size-2 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75 motion-reduce:animate-none" />
                  <span className="relative inline-flex size-2 rounded-full bg-success" />
                </span>
                <span>All Systems Operational</span>
              </Link>
            </div>
          </div>

          {/* Link Columns */}
          {FOOTER_SECTIONS.map((section) => (
            <div key={section.title} className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                {section.title}
              </h3>
              <ul className="space-y-2 text-sm text-muted-foreground">
                {section.links.map((link) => (
                  <li key={link.label}>
                    {link.external ? (
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn("inline-flex items-center gap-1", footerLink)}
                      >
                        <span>{link.label}</span>
                        <ExternalLink className="size-3 shrink-0 opacity-60" />
                      </a>
                    ) : (
                      <Link href={link.href} className={footerLink}>
                        {link.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Bottom Bar */}
        <div className="mt-12 pt-8 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <p>© {new Date().getFullYear()} DevOrbyx Inc. All rights reserved.</p>
          <div className="flex items-center gap-6">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-primary" />
              <span>Zero-Retention Code Privacy Guaranteed</span>
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
