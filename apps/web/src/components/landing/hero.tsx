import Link from "next/link";
import { ArrowRight, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WaitlistForm } from "@/components/landing/waitlist-form";

const LEDGER = [
  { label: "Policy Gates", text: "Two hard stops before any code ships." },
  { label: "Blast Radius", text: "Max files and lines enforced per run." },
  { label: "Cost Control", text: "Hard caps + auto-kill, BYOK from day one." },
  { label: "Audit Trail", text: "Every run replays deterministically." },
];

/** Introduces the product and its sign-in, API reference, and waitlist links. */
export function Hero() {
  return (
    <section className="bg-bg pt-28 pb-12 lg:pt-32 lg:pb-16">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-12">
          <div>
            <Badge variant="secondary" size="lg" className="px-3">
              Now in early access
            </Badge>
            <h1 className="mt-6 text-[clamp(2rem,5vw,3.5rem)] leading-[1.08] font-medium tracking-tight text-balance">
              AI agents write code.{" "}
              <span className="mt-2 block font-serif font-normal tracking-normal text-text-muted italic">
                Your team writes the rules.
              </span>
            </h1>
            <p className="mt-6 max-w-md text-base leading-relaxed text-text-muted">
              Define who can dispatch agents, what code they can touch, and what they can spend —
              before a single line is written.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button render={<Link href="/sign-in" />} className="min-h-11 px-4 text-ui">
                Start building
                <ArrowRight aria-hidden className="size-4" />
              </Button>
              <Button
                variant="outline"
                render={<Link href="/developers/api" />}
                className="min-h-11 px-4 text-ui"
              >
                Watch the governance loop
                <Play aria-hidden className="size-3.5" />
              </Button>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-3 text-caption text-text-muted">
              <span aria-hidden>Or</span>
              <WaitlistForm source="hero_banner" compact className="w-full max-w-xs sm:w-auto" />
              <span>for early access</span>
            </div>
          </div>
          <picture
            aria-hidden
            className="block aspect-[16/9] overflow-hidden rounded-xl border border-border bg-surface lg:aspect-[5/4]"
          >
            <source srcSet="/images/hero-beams.avif" type="image/avif" />
            {/* The existing art has a fixed aspect-ratio frame, independent of the copy and focus rings. */}
            <img
              src="/images/hero-beams.jpg"
              alt=""
              fetchPriority="high"
              className="h-full w-full object-cover"
            />
          </picture>
        </div>
        <dl className="mt-8 grid grid-cols-1 divide-y divide-border border-y border-border sm:grid-cols-2 sm:divide-y-0 md:mt-12 lg:grid-cols-4 lg:divide-x">
          {LEDGER.map((item) => (
            <div key={item.label} className="py-4 sm:pr-6 lg:px-6 lg:first:pl-0">
              <dt className="font-medium">{item.label}</dt>
              <dd className="mt-1 text-ui text-text-muted">{item.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
