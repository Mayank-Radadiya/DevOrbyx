import { Scissors, ScrollText, ShieldBan, Wallet } from "lucide-react";
import { Reveal } from "../landing/reveal";

export function Features() {
  return (
    <section
      id="features"
      className="bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100"
    >
      <div className="mx-auto max-w-7xl px-6 py-20 lg:px-12 lg:py-28">
        <Reveal>
          <p className="font-mono text-[11px] uppercase tracking-widest text-neutral-400 dark:text-neutral-500">
            Guardrails
          </p>
          <h2 className="mt-4 max-w-xl text-4xl font-semibold tracking-tight sm:text-5xl">
            policy, <span className="font-serif font-normal italic">enforced</span>
          </h2>
          <p className="mt-4 max-w-xl leading-relaxed text-neutral-500 dark:text-neutral-400">
            Limits that run before the agent does — not after the damage.
          </p>
        </Reveal>
        <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <Reveal delay={0}>
              <div className="h-full rounded-2xl border border-neutral-200 bg-white p-6 dark:border-white/10 dark:bg-white/[0.02]">
                <ShieldBan className="size-5 text-neutral-400" />
                <h3 className="mt-4 text-lg font-semibold tracking-tight">No-Go Zones</h3>
                <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
                  Paths agents may never touch. Blocked before execution.
                </p>
                <div className="mt-5 space-y-2 font-mono text-xs">
                  <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-3 py-2 dark:border-red-500/20 dark:bg-red-500/10">
                    <span className="text-neutral-700 dark:text-neutral-200">
                      /infra/prod/terraform
                    </span>
                    <span className="font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">
                      blocked
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-500/20 dark:bg-emerald-500/10">
                    <span className="text-neutral-700 dark:text-neutral-200">
                      /src/components/**
                    </span>
                    <span className="font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      allowed
                    </span>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
          <Reveal delay={0.08}>
            <div className="h-full rounded-2xl border border-neutral-200 bg-white p-6 dark:border-white/10 dark:bg-white/[0.02]">
              <Wallet className="size-5 text-neutral-400" />
              <h3 className="mt-4 text-lg font-semibold tracking-tight">Spend caps</h3>
              <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
                Kill the run before the bill surprises you.
              </p>
              <p className="mt-5 font-mono text-sm text-neutral-700 dark:text-neutral-200">
                $45.20<span className="text-neutral-400"> / $100</span>
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-white/10">
                <div className="h-full w-[45%] rounded-full bg-neutral-900 dark:bg-neutral-100" />
              </div>
            </div>
          </Reveal>
          <Reveal delay={0.16}>
            <div className="h-full rounded-2xl border border-neutral-200 bg-white p-6 dark:border-white/10 dark:bg-white/[0.02]">
              <Scissors className="size-5 text-neutral-400" />
              <h3 className="mt-4 text-lg font-semibold tracking-tight">Blast-radius limits</h3>
              <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
                Cap files, lines, and dirs per run.
              </p>
              <p className="mt-5 font-mono text-3xl font-semibold tracking-tight">−91%</p>
              <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                median blast radius vs. unconstrained runs
              </p>
            </div>
          </Reveal>
          <div className="md:col-span-2">
            <Reveal delay={0.24}>
              <div className="h-full rounded-2xl border border-neutral-200 bg-white p-6 dark:border-white/10 dark:bg-white/[0.02]">
                <ScrollText className="size-5 text-neutral-400" />
                <h3 className="mt-4 text-lg font-semibold tracking-tight">Audit log</h3>
                <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
                  Every decision, timestamped and exportable. Prove what the agent did.
                </p>
                <div className="mt-5 space-y-2 font-mono text-xs text-neutral-500 dark:text-neutral-400">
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
