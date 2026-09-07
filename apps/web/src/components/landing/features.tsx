import { Cpu, KeyRound, UserCheck, Boxes } from "lucide-react";
import { Reveal } from "../landing/reveal";

const ITEMS = [
  {
    n: "01",
    icon: Cpu,
    title: "Deterministic AI",
    body: "Same diff, same verdict. Policy checks run before the model, not after the damage.",
    snippet: "policy v14 · allow 200ms",
  },
  {
    n: "02",
    icon: UserCheck,
    title: "Human-in-the-loop Gates",
    body: "Gate A/B approvals quarantine risky writes with a reason. Merge the diff, keep the log.",
    snippet: "gate B · 2 approvals",
  },
  {
    n: "03",
    icon: KeyRound,
    title: "BYOK",
    body: "Bring your own key. Model spend bills to you, secrets never leave your vault.",
    snippet: "sk-… · zero retention",
  },
  {
    n: "04",
    icon: Boxes,
    title: "Ephemeral Sandboxes",
    body: "Temporal runs in throwaway compute. Nothing persists unless policy says so.",
    snippet: "ttl 30m · isolated",
  },
];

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
        <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ITEMS.map((item, i) => (
            <Reveal key={item.n} delay={i * 0.08}>
              <div className="flex h-full flex-col rounded-2xl border border-neutral-200 bg-white p-6">
                <item.icon className="size-5 text-neutral-400" />
                <h3 className="mt-4 text-lg font-semibold tracking-tight">{item.title}</h3>
                <p className="mt-1 flex-1 text-sm leading-relaxed text-neutral-500">{item.body}</p>
                <p className="mt-5 font-mono text-xs text-neutral-400">{item.snippet}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
