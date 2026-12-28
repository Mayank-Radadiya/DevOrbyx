import { Table, TableBody, TableCell, TableHead, TableHeader } from "@/components/ui/table";
import { SectionHeader } from "@/components/landing/section-header";

const ROWS = [
  {
    capability: "Agent access",
    before: "Whoever has repo access can trigger unlimited runs",
    after: "Role-gated propose → approve → dispatch workflow",
  },
  {
    capability: "Run visibility",
    before: "Log dump and final diff — no context on decisions",
    after: "Live step-by-step activity feed with full replay",
  },
  {
    capability: "Codebase context",
    before: "Rebuilt or partial per run, secrets included",
    after: "Persistent Project Brain, secret-redacted before LLM",
  },
  {
    capability: "Cost control",
    before: "Per-seat pricing, opaque compute, no hard limits",
    after: "Hard caps + auto-kill, BYOK option, pre-run estimates",
  },
  {
    capability: "Change scope",
    before: "Unbounded — agent decides how much to rewrite",
    after: "Blast Radius caps + No-Go Zones enforced before dispatch",
  },
];

/** Compares governed and single-player agent workflows. */
export function Differentiation() {
  return (
    <section className="border-y border-border bg-surface py-12 lg:py-16">
      <div className="mx-auto max-w-6xl px-6 lg:px-12">
        <SectionHeader
          align="center"
          title="Not another coding agent."
          lede="DevOrbyx wraps any model with governance. You pick the model — we enforce the rules."
        />
        <div className="mt-8 rounded-xl border border-border bg-bg">
          <Table className="table-fixed" aria-label="Agent governance comparison">
            <TableHeader>
              <tr>
                <TableHead
                  scope="col"
                  className="w-1/2 px-3 py-4 leading-snug whitespace-normal md:px-6"
                >
                  Single-player agents
                </TableHead>
                <TableHead
                  scope="col"
                  className="w-1/2 border-l border-border px-3 py-4 leading-snug whitespace-normal text-text md:px-6"
                >
                  With DevOrbyx
                </TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {ROWS.map((row) => (
                <tr key={row.capability} className="border-b border-border">
                  <TableCell className="px-3 py-4 align-top leading-relaxed whitespace-normal md:px-6">
                    <p className="font-medium">{row.capability}</p>
                    <p className="mt-1 text-text-muted">{row.before}</p>
                  </TableCell>
                  <TableCell className="border-l border-border px-3 py-4 align-top leading-relaxed whitespace-normal md:px-6">
                    <p className="font-medium">{row.capability}</p>
                    <p className="mt-1 text-text-muted">{row.after}</p>
                  </TableCell>
                </tr>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </section>
  );
}
