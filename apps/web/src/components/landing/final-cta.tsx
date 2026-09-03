import Link from "next/link";
import { Reveal } from "./reveal";

export function FinalCta() {
  return (
    <section className="bg-white text-neutral-900">
      <div className="mx-auto max-w-7xl px-6 pb-20 lg:px-12 lg:pb-28">
        <Reveal>
          <div className="relative overflow-hidden rounded-3xl bg-neutral-950 px-8 py-16 text-center text-neutral-100 sm:py-20">
            <div aria-hidden className="hero-dotgrid absolute inset-0" />
            <div className="relative">
              <h2 className="mx-auto max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
                Give agents a role.
              </h2>
              <p className="mx-auto mt-4 max-w-md leading-relaxed text-neutral-400">
                Spend caps, No-Go Zones, and blast-radius limits — live before the next run.
              </p>
              <Link
                href="/sign-in"
                className="mt-8 inline-flex items-center justify-center rounded-lg bg-white px-6 py-3 text-sm font-semibold text-neutral-900 transition-colors hover:bg-neutral-200"
              >
                Start governed
              </Link>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
