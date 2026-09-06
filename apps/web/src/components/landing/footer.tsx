import Link from "next/link";
import { WaitlistForm } from "@/components/landing/waitlist-form";

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";

export function Footer() {
  return (
    <footer className="border-t border-neutral-200 bg-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-6 py-14 md:grid-cols-4 lg:px-12">
        <div>
          <p className="font-mono text-sm font-semibold text-neutral-900">DevOrbyx</p>
          <p className="mt-3 max-w-xs text-sm text-neutral-500">
            Governance plane for AI coding agents. Give agents a role. Not the keys.
          </p>
          <p className="mt-4 flex items-center gap-2 font-mono text-[11px] text-neutral-400">
            <span className="size-1.5 rounded-full bg-emerald-500" /> all systems operational
          </p>
        </div>
        <div className="flex flex-col gap-2 text-sm text-neutral-600">
          <span className="font-mono text-[11px] uppercase tracking-widest text-neutral-400">
            Product
          </span>
          <Link href="#features">Features</Link>
          <Link href="#pricing">Pricing</Link>
          <Link href={docsUrl}>Documentation</Link>
        </div>
        <div className="flex flex-col gap-2 text-sm text-neutral-600">
          <span className="font-mono text-[11px] uppercase tracking-widest text-neutral-400">
            Company
          </span>
          <Link href="/status">Status</Link>
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
        </div>
        <div className="flex flex-col gap-2 text-sm text-neutral-600">
          <span className="font-mono text-[11px] uppercase tracking-widest text-neutral-400">
            Start
          </span>
          <Link href="/sign-in">Sign in</Link>
          <Link href="/sign-in?plan=pro">Start Pro trial</Link>
          <Link href="https://github.com">GitHub</Link>
          <Link href="https://twitter.com">Twitter</Link>
          <WaitlistForm source="footer" className="mt-2" />
        </div>
      </div>
    </footer>
  );
}
