import Link from "next/link";

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";
const LINK_CLASS = "w-fit rounded-md underline-offset-4 hover:text-text hover:underline";

const COLUMNS = [
  {
    label: "Product",
    links: [
      { text: "Features", href: "#features" },
      { text: "Pricing", href: "#pricing" },
      { text: "How it works", href: "#how-it-works" },
      { text: "Documentation", href: docsUrl },
    ],
  },
  {
    label: "Company",
    links: [
      { text: "Status", href: "/status" },
      { text: "Sign in", href: "/sign-in" },
      { text: "Privacy", href: "/legal/privacy" },
      { text: "Terms", href: "/legal/terms" },
    ],
  },
];

const SOCIAL = [
  { text: "GitHub", href: "https://github.com" },
  { text: "Twitter", href: "https://twitter.com" },
];

/** Collects the landing page's navigation, legal, and social links. */
export function Footer() {
  return (
    <footer className="border-t border-border bg-surface text-text">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <div className="grid gap-8 py-12 sm:grid-cols-[2fr_1fr_1fr]">
          <div>
            <p className="text-base font-semibold tracking-tight">
              Dev<span className="font-serif font-normal text-text-muted italic">Orbyx</span>
            </p>
            <p className="mt-3 max-w-xs text-ui leading-relaxed text-text-muted">
              Governance plane for AI coding agents. Give agents a role. Not the keys.
            </p>
            <p className="mt-4 flex items-center gap-2 text-caption text-success">
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-success" />
              all systems operational
            </p>
          </div>

          {COLUMNS.map((column) => (
            <div key={column.label} className="flex flex-col gap-2 text-ui text-text-muted">
              <p className="font-medium text-text">{column.label}</p>
              {column.links.map((link) => (
                <Link key={link.text} href={link.href} className={LINK_CLASS}>
                  {link.text}
                </Link>
              ))}
            </div>
          ))}
        </div>

        <div className="flex flex-col justify-between gap-3 border-t border-border py-6 text-caption text-text-muted sm:flex-row">
          <p>© {new Date().getFullYear()} DevOrbyx. All rights reserved.</p>
          <div className="flex gap-4">
            {SOCIAL.map((link) => (
              <Link key={link.text} href={link.href} className={LINK_CLASS}>
                {link.text}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
