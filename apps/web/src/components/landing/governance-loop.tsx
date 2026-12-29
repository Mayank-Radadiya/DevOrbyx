import {
  Webhook,
  FileCode,
  Shield,
  UserCheck,
  Container,
  GitCompare,
  GitPullRequest,
} from "lucide-react";
import { SectionHeader } from "@/components/landing/section-header";
import { cn } from "@/lib/utils";

const STEPS = [
  { n: "01", label: "Trigger", detail: "Webhook or manual dispatch", icon: Webhook },
  {
    n: "02",
    label: "Draft Plan",
    detail: "Agent proposes changes + test strategy",
    icon: FileCode,
  },
  {
    n: "03",
    label: "Gate 1: Intent",
    detail: "Validates No-Go Zones + Blast Radius",
    icon: Shield,
    isGate: true,
  },
  { n: "04", label: "Approval", detail: "Human reviews, edits, or rejects", icon: UserCheck },
  { n: "05", label: "Sandbox Exec", detail: "Isolated MicroVM, strict limits", icon: Container },
  {
    n: "06",
    label: "Gate 2: Outcome",
    detail: "Validates diff matches approved scope",
    icon: GitCompare,
    isGate: true,
  },
  {
    n: "07",
    label: "PR Created",
    detail: "Branch pushed, PR opened for review",
    icon: GitPullRequest,
  },
];

/** Maps the issue-to-merge path and highlights the two gate checks. */
export function GovernanceLoop() {
  return (
    <section
      id="how-it-works"
      className="scroll-mt-28 border-y border-border bg-surface py-12 lg:py-16"
    >
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <SectionHeader
          eyebrow="The governance loop"
          title={
            <>
              From issue to merge —{" "}
              <span className="font-serif font-normal text-text-muted italic">
                governed at every gate.
              </span>
            </>
          }
        />
        <ol className="mt-8 grid gap-0 md:grid-cols-2 md:gap-x-6 lg:grid-cols-7 lg:gap-4">
          {STEPS.map(({ n, label, detail, icon: Icon, isGate }) => (
            <li
              key={n}
              className="grid min-w-0 grid-cols-[auto_1fr] items-start gap-3 border-t border-border py-4 lg:grid-cols-1"
            >
              <span
                aria-hidden
                className={cn(
                  "grid size-9 place-items-center rounded-lg border border-border-control bg-bg text-text",
                  isGate && "border-success text-success"
                )}
              >
                <Icon className="size-4" />
              </span>
              <div>
                <p className="text-ui font-medium">{label}</p>
                <p className="mt-1 text-caption leading-snug text-text-muted">{detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
