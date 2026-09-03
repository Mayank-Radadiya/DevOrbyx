"use client";

import { useState } from "react";
import { Reveal } from "./reveal";
import { PolicyTerminal } from "@/components/landing/policy-terminal";

export function LiveDemo() {
  const [cap, setCap] = useState(100);
  const [zone, setZone] = useState("/infra/prod/**");

  return (
    <section className="bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <div className="mx-auto max-w-7xl px-6 py-20 lg:px-12 lg:py-28">
        <Reveal>
          <div
            id="demo"
            className="grid grid-cols-1 gap-10 rounded-3xl bg-neutral-950 p-8 text-neutral-100 sm:p-12 lg:grid-cols-2 lg:gap-12"
          >
            <div>
              <p className="font-mono text-[11px] uppercase tracking-widest text-neutral-500">
                Live demo
              </p>
              <h2 className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl">
                watch the <span className="font-serif font-normal italic">policy engine</span> work
              </h2>
              <p className="mt-4 leading-relaxed text-neutral-400">
                Tune the policy and see what agents can touch. Every decision is enforced before
                execution — not apologized for after.
              </p>
              <div className="mt-8 space-y-6">
                <div>
                  <label
                    htmlFor="demo-cap"
                    className="font-mono text-xs uppercase tracking-widest text-neutral-400"
                  >
                    Spend cap · ${cap}
                  </label>
                  <input
                    id="demo-cap"
                    type="range"
                    min={10}
                    max={500}
                    value={cap}
                    onChange={(e) => setCap(Number(e.target.value))}
                    className="mt-3 w-full accent-neutral-100"
                  />
                  <p className="mt-2 font-mono text-xs text-neutral-500">
                    Runs halt before spend passes ${cap}.
                  </p>
                </div>
                <div>
                  <label
                    htmlFor="demo-zone"
                    className="font-mono text-xs uppercase tracking-widest text-neutral-400"
                  >
                    No-go zone
                  </label>
                  <input
                    id="demo-zone"
                    type="text"
                    value={zone}
                    onChange={(e) => setZone(e.target.value)}
                    className="mt-3 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 font-mono text-sm text-neutral-200 outline-none placeholder:text-neutral-600 focus:border-white/25"
                    placeholder="/infra/prod/**"
                  />
                  <p className="mt-2 font-mono text-xs text-neutral-500">
                    Writes to {zone || "/infra/prod/**"} are blocked before execution.
                  </p>
                </div>
              </div>
            </div>
            <div className="self-center">
              {/* ponytail: static filter text, wire live filtering later if asked */}
              <PolicyTerminal />
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
