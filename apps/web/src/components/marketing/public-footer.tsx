import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { docsUrl } from "@/lib/docs-url";

export const publicLinks = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/explore", label: "Explore" },
  { href: "/pricing", label: "Pricing" },
  { href: "/developers/api", label: "Developers" },
  { href: "/status", label: "Status" },
] as const;

export const publicFocus =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg";

/** Links the DevOrbyx mark and wordmark to the public home page. */
export function PublicBrand() {
  return (
    <Link
      href="/"
      aria-label="DevOrbyx home"
      className={cn("inline-flex min-h-(--target) w-fit items-center gap-2 rounded-md font-sans text-body font-medium tracking-tight", publicFocus)}
    >
      <Image src="/icons/logo.svg" alt="" width={20} height={20} />
      <span>DevOrbyx</span>
    </Link>
  );
}

const footerLink = cn("rounded-md underline-offset-4 hover:text-text hover:underline", publicFocus);

const additionalLinks = [
  { href: "/sign-in", label: "Sign in" },
  { href: "/settings/tokens", label: "Personal Access Tokens" },
  { href: "/api/health", label: "Health Endpoints" },
  { href: "/legal/privacy", label: "Privacy Policy" },
  { href: "/legal/terms", label: "Terms of Service" },
];

/** Shares the public product, documentation and legal destinations. */
export function PublicFooter({ className }: { className?: string }) {
  return (
    <footer data-testid="marketing-footer" className={cn("border-t border-hairline bg-bg text-text", className)}>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 xl:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
          <PublicBrand />
          <nav aria-label="Footer navigation" className="flex max-w-2xl flex-wrap gap-x-5 gap-y-3 py-2 text-caption text-text-muted">
            {publicLinks.map(({ href, label }) => (
              <Link key={href} href={href} className={footerLink}>
                {href === "/developers/api" ? "REST API Reference" : label}
              </Link>
            ))}
            <a href={docsUrl} target="_blank" rel="noopener noreferrer" className={footerLink}>
              Documentation
            </a>
            <a href="/openapi.yaml" target="_blank" rel="noopener noreferrer" className={footerLink}>
              OpenAPI Specification
            </a>
            {additionalLinks.map(({ href, label }) => (
              <Link key={href} href={href} className={footerLink}>{label}</Link>
            ))}
          </nav>
        </div>
        <p className="mt-6 border-t border-hairline pt-4 text-meta text-text-muted">
          © {new Date().getFullYear()} DevOrbyx. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
