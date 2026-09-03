import { Bot, GitPullRequest, Plug, SlidersHorizontal } from "lucide-react";
import { Reveal } from "./reveal";

const STEPS = [
  {
    n: "01",
    icon: Plug,
    title: "Connect repo",
    body: "Point DevOrbyx at a repo. Agents keep their own credentials — they never see yours.",
  },
  {
    n: "02",
    icon: SlidersHorizontal,
    title: "Set policy caps+zones",
    body: "Cap spend, wall off no-go zones, and limit blast radius before the first run.",
  },
  {
    n: "03",
    icon: Bot,
    title: "Agents work inside bounds",
    body: "Every write, shell call, and secret access is checked against policy in real time.",
  },
  {
    n: "04",
    icon: GitPullRequest,
    title: "Review & merge",
    body: "Blocked actions are quarantined with a reason. Merge the diff, keep the audit log.",
  },
];

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      className="bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100"
    >
      <div className="mx-auto max-w-7xl px-6 py-20 lg:px-12 lg:py-28">
        <Reveal>
          <p className="font-mono text-[11px] uppercase tracking-widest text-neutral-400 dark:text-neutral-500">
            How it works
          </p>
          <h2 className="mt-4 max-w-xl text-4xl font-semibold tracking-tight sm:text-5xl">
            governed in <span className="font-serif font-normal italic">four steps</span>
          </h2>
        </Reveal>
        <div className="mt-12 space-y-4">
          {STEPS.map((s, i) => (
            <Reveal key={s.n} delay={i * 0.08}>
              <div className="grid grid-cols-[auto_1fr] gap-6 rounded-2xl border border-neutral-200 bg-white p-6 sm:grid-cols-[80px_1fr_1fr] sm:gap-8 sm:p-8 dark:border-white/10 dark:bg-white/[0.02]">
                <span className="font-mono text-3xl font-semibold tracking-tight text-neutral-300 sm:sticky sm:top-24 sm:self-start dark:text-neutral-700">
                  {s.n}
                </span>
                <div className="col-span-1 sm:col-span-1">
                  <s.icon className="size-5 text-neutral-400" />
                  <h3 className="mt-4 text-lg font-semibold tracking-tight">{s.title}</h3>
                </div>
                <p className="col-span-2 text-sm leading-relaxed text-neutral-500 sm:col-span-1 sm:self-center dark:text-neutral-400">
                  {s.body}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
