"use client";

import { useRef } from "react";
import { motion, useReducedMotion, useInView } from "motion/react";
import { Reveal } from "@/components/landing/reveal";
import { PolicyTerminal } from "@/components/landing/policy-terminal";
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

    // Check for key-value pair
    const kvMatch = line.match(/^(\s*)([^:]+)(:\s*)(.*)$/);
    if (kvMatch) {
      const [, indent, key, colonSpace, value] = kvMatch;
      let valueSpan = null;
      if (value) {
        if (value === "true" || value === "false") {
          valueSpan = <span className="text-indigo-400/70">{value}</span>;
        } else if (value.startsWith('"') || value.startsWith("'")) {
          valueSpan = <span className="text-amber-300/70">{value}</span>;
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
          <span className="text-emerald-400/80">{key}</span>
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
      transition={{ duration: 0.4, delay: index * 0.04, ease: EASE_OUT }}
      className="block whitespace-pre"
    >
      {renderHighlighted()}
    </motion.span>
  );
}

export function PolicyShowcase() {
  const codeRef = useRef<HTMLPreElement>(null);
  const isInView = useInView(codeRef, { once: true, margin: "-10% 0px" });
  const reducedMotion = useReducedMotion();

  return (
    <section className="bg-[#0d0b0f] py-28 lg:py-36 border-b border-white/5">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        <Reveal>
          <div className="mb-16">
            <h2 className="font-mono text-[11px] tracking-[0.15em] uppercase text-white/40 mb-4">
              CONFIGURATION
            </h2>
            <p className="text-[clamp(2rem,4vw,3.5rem)] font-light tracking-[-0.02em] leading-[1.08] text-white">
              Configure once.
              <span className="font-serif font-normal italic text-white/70">
                {" "}
                Enforce everywhere.
              </span>
            </p>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-8 mt-16 items-start">
          <Reveal>
            <PolicyTerminal />
          </Reveal>

          <Reveal delay={0.15}>
            <div className="rounded-xl border border-white/[0.08] bg-[#0d0b0f] overflow-hidden">
              <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-2.5">
                <div className="size-2.5 rounded-full bg-amber-400/50" />
                <span className="font-mono text-[10px] text-white/30 tracking-widest uppercase">
                  .devorbyx.yml
                </span>
              </div>
              <pre ref={codeRef} className="p-4 overflow-x-auto">
                <code className="font-mono text-[13px] leading-relaxed">
                  {YAML_CONTENT.map((line, i) => (
                    <YamlLine
                      key={i}
                      line={line}
                      index={i}
                      isInView={isInView}
                      reducedMotion={reducedMotion}
                    />
                  ))}
                </code>
              </pre>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
