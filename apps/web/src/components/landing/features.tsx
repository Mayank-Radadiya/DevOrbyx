import { Scissors, ScrollText, ShieldBan, Wallet } from "lucide-react";
import { Reveal } from "../landing/reveal";

export function Features() {
  return (
    <section id="features" className="scroll-mt-20 bg-white text-neutral-900">
      <div className="mx-auto max-w-7xl px-6 py-20 lg:px-12 lg:py-28">
        <Reveal>
          <p className="font-mono text-[11px] uppercase tracking-widest text-neutral-400">
            Guardrails
          </p>
          <h2 className="mt-4 max-w-xl text-4xl font-semibold tracking-tight sm:text-5xl">
            policy, <span className="font-serif font-normal italic">enforced</span>
          </h2>
          <p className="mt-4 max-w-xl leading-relaxed text-neutral-500">
            Limits that run before the agent does — not after the damage.
          </p>
        </Reveal>
        <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <Reveal delay={0}>
              <div className="h-full rounded-2xl border border-neutral-200 bg-white p-6">
                <ShieldBan className="size-5 text-neutral-400" />
                <h3 className="mt-4 text-lg font-semibold tracking-tight">No-Go Zones</h3>
                <p className="mt-1 text-sm leading-relaxed text-neutral-500">
                  Paths agents may never touch. Blocked before execution.
                </p>
                <div className="mt-5 space-y-2 font-mono text-xs">
                  <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-3 py-2">
                    <span className="text-neutral-700">/infra/prod/terraform</span>
                    <span className="font-semibold uppercase tracking-wider text-red-600">
                      blocked
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                    <span className="text-neutral-700">/src/components/**</span>
                    <span className="font-semibold uppercase tracking-wider text-emerald-600">
                      allowed
                    </span>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
          <Reveal delay={0.08}>
            <div className="h-full rounded-2xl border border-neutral-200 bg-white p-6">
              <Wallet className="size-5 text-neutral-400" />
              <h3 className="mt-4 text-lg font-semibold tracking-tight">Spend caps</h3>
              <p className="mt-1 text-sm leading-relaxed text-neutral-500">
                Kill the run before the bill surprises you.
              </p>
              <p className="mt-5 font-mono text-sm text-neutral-700">
                $45.20<span className="text-neutral-400"> / $100</span>
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-100">
                <div className="h-full w-[45%] rounded-full bg-neutral-900" />
              </div>
            </div>
          </Reveal>
          <Reveal delay={0.16}>
            <div className="h-full rounded-2xl border border-neutral-200 bg-white p-6">
              <Scissors className="size-5 text-neutral-400" />
              <h3 className="mt-4 text-lg font-semibold tracking-tight">Blast-radius limits</h3>
              <p className="mt-1 text-sm leading-relaxed text-neutral-500">
                Cap files, lines, and dirs per run.
              </p>
              <p className="mt-5 font-mono text-3xl font-semibold tracking-tight">−91%</p>
              <p className="mt-1 text-sm text-neutral-500">
                median blast radius vs. unconstrained runs
              </p>
            </div>
          </Reveal>
          <div className="md:col-span-2">
            <Reveal delay={0.24}>
              <div className="h-full rounded-2xl border border-neutral-200 bg-white p-6">
                <ScrollText className="size-5 text-neutral-400" />
                <h3 className="mt-4 text-lg font-semibold tracking-tight">Audit log</h3>
                <p className="mt-1 text-sm leading-relaxed text-neutral-500">
                  Every decision, timestamped and exportable. Prove what the agent did.
                </p>
                <div className="mt-5 space-y-2 font-mono text-xs text-neutral-500">
                  <p>
                    <span className="text-neutral-400">10:42:07</span> run started · policy v14
                  </p>
                  <p>
                    <span className="text-neutral-400">10:42:09</span> write blocked ·
                    /infra/prod/terraform
                  </p>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
