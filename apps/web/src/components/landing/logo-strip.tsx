import { Reveal } from "../landing/reveal";

const WORDMARKS = ["Acme", "Northwind", "Vercelia", "Quantia", "Loopwork", "Hexlab"];

export function LogoStrip() {
  return (
    <section
      id="trusted"
      className="bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100"
    >
      <div className="mx-auto max-w-7xl px-6 py-14 lg:px-12">
        <Reveal>
          <p className="text-center font-mono text-[11px] uppercase tracking-widest text-neutral-400 dark:text-neutral-500">
            trusted by engineering leads
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-12 gap-y-4">
            {WORDMARKS.map((w) => (
              <span
                key={w}
                className="font-mono text-lg font-semibold tracking-tight text-neutral-400 dark:text-neutral-600"
              >
                {w}
              </span>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
