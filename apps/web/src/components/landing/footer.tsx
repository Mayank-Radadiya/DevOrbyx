import Link from "next/link";

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";

// The hero's focus ring, verbatim. Ten links in here; hoisted so they cannot
// drift apart from each other or from the sections above.
const RING =
  "focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-ink";
const HOVER = "transition-colors duration-500 ease-out";
const LABEL = "font-mono text-[11px] uppercase tracking-[0.15em] text-white/40";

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

export function Footer() {
  return (
    <footer className="relative overflow-hidden border-t border-white/[0.06] bg-ink">
      {/* Ember spill from the CTA above, so the page does not end on a hard
          edge. Same device as the hero, no new vocabulary. */}
      <div className="hero-ember pointer-events-none absolute inset-0 opacity-60" />
      <div className="signin-noise pointer-events-none absolute inset-0" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-signal-amber/25 to-transparent" />

      <div className="relative mx-auto max-w-7xl px-6 lg:px-12">
        <div className="grid gap-10 py-14 md:grid-cols-3">
          <div>
            <p className="text-[17px] font-semibold tracking-tight text-white">
              Dev
              <span className="font-serif font-normal italic text-white/70">Orbyx</span>
            </p>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-white/50">
              Governance plane for AI coding agents. Give agents a role. Not the keys.
            </p>
            <p className={`mt-4 flex items-center gap-2 ${LABEL} normal-case`}>
              <span className="relative flex size-1.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-signal-emerald opacity-60" />
                <span className="relative inline-flex size-1.5 rounded-full bg-signal-emerald" />
              </span>
              all systems operational
            </p>
          </div>

          {COLUMNS.map((column) => (
            <div key={column.label} className="flex flex-col gap-2 text-sm text-white/60">
              <span className={LABEL}>{column.label}</span>
              {column.links.map((link) => (
                <Link
                  key={link.text}
                  href={link.href}
                  className={`rounded-sm hover:text-white focus-visible:outline-none ${RING} ${HOVER}`}
                >
                  {link.text}
                </Link>
              ))}
            </div>
          ))}
        </div>

        <div className="flex flex-col items-center justify-between gap-4 border-t border-white/5 py-6 sm:flex-row">
          <p className="font-mono text-[11px] text-white/30">
            © {new Date().getFullYear()} DevOrbyx. All rights reserved.
          </p>
          <div className="flex items-center gap-4">
            {SOCIAL.map((link) => (
              <Link
                key={link.text}
                href={link.href}
                className={`rounded-sm text-sm text-white/30 hover:text-white/60 focus-visible:outline-none ${RING} ${HOVER}`}
              >
                {link.text}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
