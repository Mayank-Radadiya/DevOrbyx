import { Card } from "@/components/ui/card";
import { PolicyTerminal } from "@/components/landing/policy-terminal";
import { SectionHeader } from "@/components/landing/section-header";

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

/** Pairs the interactive policy feed with an example configuration. */
export function PolicyShowcase() {
  return (
    <section className="bg-bg py-12 lg:py-16">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <SectionHeader
          eyebrow="Configuration"
          title={
            <>
              Configure once.{" "}
              <span className="font-serif font-normal text-text-muted italic">
                Enforce everywhere.
              </span>
            </>
          }
        />
        <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <PolicyTerminal />
          <Card>
            <div className="border-b border-border px-4 py-3 font-mono text-caption text-text-muted">
              .devorbyx.yml
            </div>
            <pre className="px-4 py-3 font-mono text-caption leading-relaxed whitespace-pre-wrap wrap-anywhere">
              <code>{YAML_CONTENT.join("\n")}</code>
            </pre>
          </Card>
        </div>
      </div>
    </section>
  );
}
