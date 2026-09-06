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

export function MarketingFooter({ className }: MarketingFooterProps) {
  return (
    <footer
      data-testid="marketing-footer"
      className={cn("border-t border-border/50 bg-card/30 text-foreground", className)}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-5 lg:gap-12">
          {/* Brand Column */}
          <div className="col-span-2 space-y-4">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-lg border border-border/80 bg-card p-1 shadow-xs">
                <Image
                  src="/icons/logo.svg"
                  alt="DevOrbit Logo"
                  width={20}
                  height={20}
                  priority
                  className="drop-shadow-[0_1px_4px_rgba(77,133,255,0.35)]"
                  style={{ width: "auto", height: "auto" }}
                />
              </span>
              <span className="text-base font-bold tracking-tight text-foreground font-sans">
                DevOrbit
              </span>
            </Link>
            <p className="text-sm text-muted-foreground max-w-sm leading-relaxed">
              Autonomous AI software engineering platform. Accelerate pull request reviews, enforce
              zero-trust security guardrails, and track engineering velocity with zero friction.
            </p>
            <div className="pt-2">
              <Link
                href="/status"
                className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 transition-colors"
              >
                <span className="relative flex size-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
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
                        className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                      >
                        <span>{link.label}</span>
                        <ExternalLink className="size-3 opacity-60" />
                      </a>
                    ) : (
                      <Link href={link.href} className="hover:text-foreground transition-colors">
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
        <div className="mt-12 pt-8 border-t border-border/40 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <p>© {new Date().getFullYear()} DevOrbit Inc. All rights reserved.</p>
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
