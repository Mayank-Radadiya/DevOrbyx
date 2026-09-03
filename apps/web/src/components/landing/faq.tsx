import { Reveal } from "./reveal";

const ITEMS = [
  {
    q: "Does DevOrbyx work with my existing product and stack?",
    a: "Yes. Point DevOrbyx at a repo and agents keep working inside the tools they already use — now inside your policy bounds.",
  },
  {
    q: "How long does it take to start?",
    a: "Minutes. Connect a repo, set spend caps and No-Go Zones, and the first governed run can start the same day.",
  },
  {
    q: "What does the retainer include?",
    a: "The retainer covers policy setup, zone design, and ongoing tuning — plus priority support and quarterly audit reviews.",
  },
  {
    q: "Can I pause or cancel anytime?",
    a: "Yes. Pause enforcement or cancel in one click. Your audit log stays exportable either way.",
  },
  {
    q: "Do you train on my code?",
    a: "No. Zero-retention processing — snippets live in ephemeral memory for the review and are never stored or used for training.",
  },
];

export function Faq() {
  return (
    <section id="faq" className="bg-white text-neutral-900">
      <div className="mx-auto max-w-4xl px-6 py-20 lg:py-28">
        <Reveal>
          <p className="font-mono text-[11px] uppercase tracking-widest text-neutral-400">FAQ</p>
          <h2 className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl">
            Questions, <span className="font-serif font-normal italic">answered</span>
          </h2>
        </Reveal>
        <div className="mt-12 space-y-3">
          {ITEMS.map((item, i) => (
            <Reveal key={item.q} delay={i * 0.05}>
              <details className="group rounded-2xl border border-neutral-200 bg-white px-5 py-4">
                <summary className="cursor-pointer text-sm font-semibold sm:text-base">
                  {item.q}
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-neutral-500">{item.a}</p>
              </details>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
