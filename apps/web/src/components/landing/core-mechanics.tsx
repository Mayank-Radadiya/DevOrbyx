import { AlertTriangle, CheckCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Progress, ProgressIndicator, ProgressTrack } from "@/components/ui/progress";
import { SectionHeader } from "@/components/landing/section-header";
import { PolicyTerminal } from "@/components/landing/policy-terminal";
import { cn } from "@/lib/utils";

const FILE_TREE = [
  { name: "src/auth/handler.ts", status: "indexed" },
  { name: ".env.production", status: "redacted" },
  { name: "src/api/routes.ts", status: "indexed" },
  { name: "config/secrets.yml", status: "redacted" },
  { name: "src/lib/db.ts", status: "indexed" },
];

const STEPS = ["PROPOSED", "APPROVED", "EXECUTING"];

/** Shows how policies govern scope, approval, context, and budget. */
export function CoreMechanics() {
  return (
    <section id="features" className="scroll-mt-28 bg-bg py-12 lg:py-16">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <SectionHeader
          align="center"
          eyebrow="Core Mechanics"
          title={
            <>
              Governance by{" "}
              <span className="font-serif font-normal text-text-muted italic">design.</span>
            </>
          }
        />

        <div className="mt-8 grid gap-4 md:grid-cols-6 lg:grid-cols-12">
          <Card className="flex min-w-0 flex-col md:col-span-6 lg:col-span-7">
            <div className="p-6">
              <p className="text-caption font-medium text-text-muted">Real-time enforcement</p>
              <h3 className="mt-2 text-xl font-medium">Governance enforced at every step</h3>
              <p className="mt-2 max-w-lg text-ui leading-relaxed text-text-muted">
                Catch rogue changes and compliance violations before they execute, not in
                post-mortem.
              </p>
            </div>
            <PolicyTerminal
              compact
              className="mt-auto rounded-t-none border-x-0 border-b-0 bg-bg"
            />
          </Card>

          <Card className="min-w-0 p-6 md:col-span-6 lg:col-span-5">
            <p className="text-caption font-medium text-text-muted">Persistent context</p>
            <h3 className="mt-2 text-xl font-medium">Secret-redacted Project Brain</h3>
            <p className="mt-2 text-ui leading-relaxed text-text-muted">
              Embeddings persist across sessions. Secrets are redacted before they reach any LLM.
            </p>

            <ul className="mt-6 divide-y divide-border rounded-lg border border-border bg-bg px-3 font-mono text-caption">
              {FILE_TREE.map((file) => {
                const isRedacted = file.status === "redacted";
                return (
                  <li key={file.name} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2">
                    <span
                      aria-hidden
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        isRedacted ? "bg-danger" : "bg-success"
                      )}
                    />
                    <span className={cn("wrap-anywhere", isRedacted && "text-danger line-through")}>
                      {file.name}
                    </span>
                    {isRedacted && <span className="text-danger">[REDACTED]</span>}
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card className="flex min-w-0 flex-col p-6 md:col-span-2 lg:col-span-4">
            <p className="text-caption font-medium text-text-muted">Scope limits</p>
            <h3 className="mt-2 text-xl font-medium">Blast Radius caps</h3>
            <p className="mt-2 flex-1 text-ui leading-relaxed text-text-muted">
              Prevent agents from running amok across your codebase.
            </p>
            <div className="mt-6">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="font-mono text-caption text-text-muted">
                  12 / 15 files · 342 / 400 lines
                </span>
                <Badge variant="warning" className="px-2">
                  WARN
                </Badge>
              </div>
              <Progress aria-label="Example file usage" value={12} max={15}>
                <ProgressTrack className="h-2 bg-border">
                  <ProgressIndicator className="h-full bg-warning" />
                </ProgressTrack>
              </Progress>
            </div>
          </Card>

          <Card className="flex min-w-0 flex-col p-6 md:col-span-2 lg:col-span-4">
            <p className="text-caption font-medium text-text-muted">Human approval</p>
            <h3 className="mt-2 text-xl font-medium">Plan → Review → Execute</h3>
            <p className="mt-2 flex-1 text-ui leading-relaxed text-text-muted">
              Pause execution at critical junctures for manual review.
            </p>

            <ol className="mt-6 space-y-1 font-mono text-caption">
              {STEPS.map((step) => (
                <li
                  key={step}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-bg px-3 py-2"
                >
                  {step}
                  {step === "PROPOSED" && (
                    <AlertTriangle aria-hidden className="size-4 shrink-0 text-warning" />
                  )}
                </li>
              ))}
            </ol>
          </Card>

          <Card className="flex min-w-0 flex-col p-6 md:col-span-2 lg:col-span-4">
            <p className="text-caption font-medium text-text-muted">Budget enforcement</p>
            <h3 className="mt-2 text-xl font-medium">Hard caps, not hope</h3>
            <p className="mt-2 flex-1 text-ui leading-relaxed text-text-muted">
              Cut off API requests automatically when thresholds are met.
            </p>

            <div className="mt-6">
              <p className="mb-2 flex flex-wrap items-baseline gap-x-2 font-mono tabular-nums">
                <span className="text-2xl font-medium">$45.20</span>
                <span className="text-caption text-text-muted">of $100 limit</span>
              </p>
              <Progress aria-label="Example budget usage" value={45.2}>
                <ProgressTrack className="h-2 bg-border">
                  <ProgressIndicator className="h-full bg-success" />
                </ProgressTrack>
              </Progress>
              <p className="mt-3 flex items-start gap-2 text-caption font-medium text-success">
                <CheckCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
                Under budget · auto-kill armed
              </p>
            </div>
          </Card>
        </div>
      </div>
    </section>
  );
}
