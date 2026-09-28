import Link from "next/link";

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";

export function Footer() {
  return (
    <footer className="border-t border-white/10 bg-[#0d0b0f]">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        {/* Main grid */}
        <div className="grid gap-10 py-14 md:grid-cols-3">
          {/* Brand column */}
          <div>
            <p className="text-[17px] font-semibold tracking-tight text-white">
              Dev<span className="font-serif font-normal italic text-white/70">Orbyx</span>
            </p>
            <p className="mt-3 max-w-xs text-sm text-white/50">
              Governance plane for AI coding agents. Give agents a role. Not the keys.
            </p>
            <p className="mt-4 flex items-center gap-2 font-mono text-[11px] text-white/40">
              <span className="size-1.5 rounded-full bg-emerald-500" /> all systems operational
            </p>
          </div>
          {/* Product column */}
          <div className="flex flex-col gap-2 text-sm text-white/60">
            <span className="font-mono text-[11px] uppercase tracking-widest text-white/40">
              Product
            </span>
            <Link href="#features" className="hover:text-white transition-colors">
              Features
            </Link>
            <Link href="#pricing" className="hover:text-white transition-colors">
              Pricing
            </Link>
            <Link href="#how-it-works" className="hover:text-white transition-colors">
              How it works
            </Link>
            <Link href={docsUrl} className="hover:text-white transition-colors">
              Documentation
            </Link>
          </div>
          {/* Company column */}
          <div className="flex flex-col gap-2 text-sm text-white/60">
            <span className="font-mono text-[11px] uppercase tracking-widest text-white/40">
              Company
            </span>
            <Link href="/status" className="hover:text-white transition-colors">
              Status
            </Link>
            <Link href="/sign-in" className="hover:text-white transition-colors">
              Sign in
            </Link>
            <Link href="/legal/privacy" className="hover:text-white transition-colors">
              Privacy
            </Link>
            <Link href="/legal/terms" className="hover:text-white transition-colors">
              Terms
            </Link>
          </div>
        </div>
        {/* Bottom bar */}
        <div className="border-t border-white/5 py-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="font-mono text-[11px] text-white/30">
            © {new Date().getFullYear()} DevOrbyx. All rights reserved.
          </p>
          <div className="flex items-center gap-4">
            <Link
              href="https://github.com"
              className="text-white/30 hover:text-white/60 transition-colors text-sm"
            >
              GitHub
            </Link>
            <Link
              href="https://twitter.com"
              className="text-white/30 hover:text-white/60 transition-colors text-sm"
            >
              Twitter
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
