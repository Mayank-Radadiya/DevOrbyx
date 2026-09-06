import Link from "next/link";
import { Reveal } from "./reveal";

const PLANS = [
  {
    name: "Free",
    price: "$0",
    body: "1 repo · 10 PR reviews/mo · 50 chat queries. Standard guardrails.",
    href: "/sign-in?plan=free",
    cta: "Start for Free",
  },
  {
    name: "Pro",
    price: "$20",
    body: "100 repos · 500 reviews/mo · custom guardrails, SSE telemetry.",
    href: "/sign-in?plan=pro",
    cta: "Start Pro Trial",
  },
  {
    name: "Enterprise",
    price: "Custom",
    body: "Unlimited scale · VPC/on-prem · SSO, audit streaming, SLA.",
    href: "mailto:sales@devorbit.io?subject=DevOrbit%20Enterprise%20Inquiry",
    cta: "Contact Sales",
  },
];

export function PricingTeaser() {
  return (
    <section id="pricing" className="scroll-mt-20 bg-white text-neutral-900">
      <div className="mx-auto max-w-7xl px-6 py-20 lg:px-12 lg:py-28">
        <Reveal>
          <p className="font-mono text-[11px] uppercase tracking-widest text-neutral-400">
            Pricing
          </p>
          <h2 className="mt-4 max-w-xl text-4xl font-semibold tracking-tight sm:text-5xl">
            start free, <span className="font-serif font-normal italic">scale governed</span>
          </h2>
        </Reveal>
        <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PLANS.map((p, i) => (
            <Reveal key={p.name} delay={i * 0.08}>
              <div className="flex h-full flex-col rounded-2xl border border-neutral-200 bg-white p-6 sm:p-8">
                <h3 className="text-lg font-semibold tracking-tight">{p.name}</h3>
                <p className="mt-2 font-mono text-4xl font-semibold tracking-tight">
                  {p.price}
                  <span className="text-sm font-normal text-neutral-400"> / mo</span>
                </p>
                <p className="mt-3 text-sm leading-relaxed text-neutral-500">{p.body}</p>
                <Link
                  href={p.href}
                  className="mt-6 inline-flex items-center justify-center rounded-lg bg-neutral-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-neutral-700"
                >
                  {p.cta}
                </Link>
              </div>
            </Reveal>
          ))}
        </div>
        <Reveal delay={0.16}>
          <p className="mt-8 text-sm text-neutral-500">
            Need Enterprise or annual billing?{" "}
            <Link href="/pricing" className="font-semibold text-neutral-900 underline">
              See full pricing
            </Link>
          </p>
        </Reveal>
      </div>
    </section>
  );
}
