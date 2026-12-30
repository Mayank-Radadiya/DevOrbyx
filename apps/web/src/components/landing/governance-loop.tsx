import { SectionHeader } from "@/components/landing/section-header";
import { WalkthroughEvidence } from "@/components/landing/walkthrough-evidence";
import { DiffEvidence } from "@/components/redesign/diff-evidence";
import { Badge } from "@/components/ui/badge";

const proposedPath = "test/hooks/retry.ts";

/** Walks through intent, the human decision, and the verified outcome of one change. */
export function GovernanceLoop() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="governance-title"
      className="scroll-mt-20 border-y border-hairline bg-surface py-10 sm:py-14"
    >
      <div className="mx-auto grid max-w-[79rem] gap-8 px-4 sm:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-16 xl:px-8">
        <SectionHeader
          id="governance-title"
          title="How it works"
          lede="Three checks stand between a proposed edit and a pull request."
          className="self-start"
        />

        <ol className="min-w-0 divide-y divide-hairline border-y border-hairline" role="list">
          <li className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-3 py-5 sm:gap-4">
            <span
              aria-hidden="true"
              className="grid size-6 place-items-center rounded-md bg-panel text-meta text-text-muted"
            >
              1
            </span>
            <div className="min-w-0 space-y-3">
              <h3 className="text-section font-medium tracking-tight">Check intent</h3>
              <p className="max-w-prose text-ui text-text-muted">
                Gate 1 checks the proposed files against your workspace rules before sandbox work
                starts.
              </p>
              <WalkthroughEvidence>
                <dl className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-panel px-3 py-2 text-caption">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                    <dt className="text-text-muted">Proposed file</dt>
                    <dd className="min-w-0">
                      <code className="wrap-anywhere">{proposedPath}</code>
                    </dd>
                  </div>
                  <div>
                    <dt className="sr-only">Intent verdict</dt>
                    <dd>
                      <Badge variant="success">Path allowed</Badge>
                    </dd>
                  </div>
                </dl>
              </WalkthroughEvidence>
            </div>
          </li>
          <li className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-3 py-5 sm:gap-4">
            <span
              aria-hidden="true"
              className="grid size-6 place-items-center rounded-md bg-panel text-meta text-text-muted"
            >
              2
            </span>
            <div className="min-w-0 space-y-3">
              <h3 className="text-section font-medium tracking-tight">Get a human decision</h3>
              <p className="max-w-prose text-ui text-text-muted">
                A reviewer sees the proposed edit and estimate before deciding whether work can
                proceed.
              </p>
              <WalkthroughEvidence>
                <dl className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-hairline bg-panel px-3 py-2 text-caption">
                  <div className="min-w-0">
                    <dt className="text-text-muted">Reviewer</dt>
                    <dd>Mina Patel</dd>
                  </div>
                  <div className="tabular-nums">
                    <dt className="text-text-muted">Estimated spend</dt>
                    <dd>$2.40</dd>
                  </div>
                  <div className="ml-auto">
                    <dt className="sr-only">Decision</dt>
                    <dd>
                      <Badge variant="success">Approved</Badge>
                    </dd>
                  </div>
                </dl>
              </WalkthroughEvidence>
            </div>
          </li>
          <li className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-3 py-5 sm:gap-4">
            <span
              aria-hidden="true"
              className="grid size-6 place-items-center rounded-md bg-panel text-meta text-text-muted"
            >
              3
            </span>
            <div className="min-w-0 space-y-3">
              <h3 className="text-section font-medium tracking-tight">Check the outcome</h3>
              <p className="max-w-prose text-ui text-text-muted">
                Gate 2 compares the actual diff with the approved plan before a pull request can
                open.
              </p>
              <WalkthroughEvidence>
                <DiffEvidence
                  filename={proposedPath}
                  type="Verified change"
                  lines={[
                    { kind: "delete", oldNumber: 42, text: "expect(attempts).toBe(5)" },
                    { kind: "add", newNumber: 42, text: "expect(attempts).toBe(3)" },
                  ]}
                />
              </WalkthroughEvidence>
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}
