"use client";

import { motion } from "motion/react";

import { PolicyTerminal } from "@/components/landing/policy-terminal";
import { SectionHeader } from "@/components/landing/section-header";
import { useSectionEnter } from "@/lib/hooks/use-section-enter";
import { EASE_OUT } from "@/lib/ease";

const YAML_CONTENT = [
  "# .devorbyx.yml",
  "",
  "blast_radius:",
  "  max_files: 12",
  "  max_lines: 400",
  "",
  "no_go_zones:",
  "  - core/auth/**",
  "  - .github/workflows/**",
  "  - infra/prod/**",
  "",
  "cost:",
  "  hard_cap_per_run: $100",
  "  auto_kill: true",
  "  byok: true",
  "",
  "testing:",
  "  required: true",
  '  command: "bun test --coverage"',
];

function YamlLine({
  line,
  index,
  isInView,
  reducedMotion,
}: {
  line: string;
  index: number;
  isInView: boolean;
  reducedMotion: boolean | null;
}) {
  const renderHighlighted = () => {
    if (!line) return <span>&nbsp;</span>;
    if (line.trim().startsWith("#")) {
      return <span className="text-white/25">{line}</span>;
    }

    // Check for list item
    const listMatch = line.match(/^(\s*-\s*)(.*)$/);
    if (listMatch && !line.includes(":")) {
      return (
        <>
          <span className="text-white/30">{listMatch[1]}</span>
          <span className="text-white/60">{listMatch[2]}</span>
        </>
      );
    }

    /* `(:\s*)` is greedy, so it swallows the colon *and* every space after it.
       slice(1) drops only the colon, which is what preserves the value's own
       indentation and any column alignment after it. */
    const kvMatch = line.match(/^(\s*)([^:]+)(:\s*)(.*)$/);
    if (kvMatch) {
      const [, indent, key, colonSpace, value] = kvMatch;
      let valueSpan = null;
      if (value) {
        if (value === "true" || value === "false") {
          valueSpan = <span className="text-signal-indigo/70">{value}</span>;
        } else if (value.startsWith('"') || value.startsWith("'")) {
          valueSpan = <span className="text-signal-amber/70">{value}</span>;
        } else if (!isNaN(Number(value))) {
          valueSpan = <span className="text-white/60">{value}</span>;
        } else {
          // Defaults to number/value color like $100
          valueSpan = <span className="text-white/60">{value}</span>;
        }
      }
      return (
        <>
          <span>{indent}</span>
          <span className="text-signal-emerald/80">{key}</span>
          <span className="text-white/30">:</span>
          <span>{colonSpace.slice(1)}</span>
          {valueSpan}
        </>
      );
    }

    return <span className="text-white/60">{line}</span>;
  };

  return (
    <motion.span
      initial={{ opacity: reducedMotion ? 1 : 0 }}
      animate={{ opacity: reducedMotion ? 1 : isInView ? 1 : 0 }}
      transition={{ duration: 0.4, delay: 0.25 + index * 0.04, ease: EASE_OUT }}
      className="block whitespace-pre"
    >
      {renderHighlighted()}
    </motion.span>
  );
}

export function PolicyShowcase() {
  /* One in-view flag for the whole section. It used to be three: a `Reveal` on
     the header, one on each grid column, and a fourth on the <pre> for the line
     stagger. Four systems, three visible entrances for two panels. */
  const {
    ref: sectionRef,
    inView,
    reducedMotion,
    enter,
  } = useSectionEnter<HTMLDivElement>("dense");

  return (
    <section className="bg-ink py-24 lg:py-32">
      <div ref={sectionRef} className="mx-auto max-w-7xl px-6 lg:px-12">
        <motion.div {...enter(0)}>
          <SectionHeader
            eyebrow="Configuration"
            title={
              <>
                Configure once.
                <span className="font-serif font-normal italic text-white/70">
                  {" "}
                  Enforce everywhere.
                </span>
              </>
            }
          />
        </motion.div>

        {/* `items-start` so the shorter file panel sits flush with the terminal
            rather than being stretched to its height. */}
        <div className="mt-16 grid grid-cols-1 items-start gap-8 lg:grid-cols-[1.2fr_1fr]">
          <motion.div {...enter(1)}>
            <PolicyTerminal />
          </motion.div>

          <motion.div
            {...enter(2)}
            className="overflow-hidden rounded-xl border border-white/[0.08] bg-ink-raised shadow-2xl"
          >
            <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-2.5">
              <div className="size-2.5 rounded-full bg-amber-400/50" />
              <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-white/30">
                .devorbyx.yml
              </span>
            </div>
            <pre className="overflow-x-auto p-4">
              <code className="font-mono text-caption leading-relaxed">
                {YAML_CONTENT.map((line, i) => (
                  <YamlLine
                    key={i}
                    line={line}
                    index={i}
                    isInView={inView}
                    reducedMotion={reducedMotion}
                  />
                ))}
              </code>
            </pre>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
