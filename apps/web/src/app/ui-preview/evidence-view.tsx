import { DiffEvidence, type DiffEvidenceProps } from "@/components/redesign/diff-evidence";
import { PageHeader } from "@/components/redesign/page-header";
import { SpendCapMeter } from "@/components/redesign/spend-cap-meter";
import { largeSpend, longPath } from "@/lib/ui-preview/fixture-data";

const diff: DiffEvidenceProps = {
  filename: "src/hooks/retry.ts",
  type: "Verified change",
  lines: [
    { kind: "context", text: "describe('queue retries', () => {", oldNumber: 40, newNumber: 40 },
    { kind: "delete", text: "  expect(attempts).toBe(5)", oldNumber: 41 },
    { kind: "add", text: "  expect(attempts).toBe(3)", newNumber: 41 },
  ],
};

/** Shows a normal diff and the long-path and spend edge cases. */
export default function EvidenceView({ state }: { state: string }) {
  const stress = state === "stress";
  const evidence = stress ? {
    ...diff,
    filename: longPath,
    lines: [...diff.lines, { kind: "add" as const, text: `import "${longPath}";`, newNumber: 42 }],
  } : diff;

  return (
    <div className="mx-auto grid max-w-4xl min-w-0 gap-6 px-4 py-6 sm:px-6 xl:px-8">
      <PageHeader title="Run evidence and spend" />
      <DiffEvidence {...evidence} />
      {stress ? (
        <>
          <SpendCapMeter spent={largeSpend} cap={1_500_000} label="Large settled spend" />
          <SpendCapMeter spent={0} cap={0} label="Zero cap" />
          <SpendCapMeter spent={largeSpend} cap={1_000_000} label="Overage" />
        </>
      ) : <SpendCapMeter spent={420} cap={500} />}
    </div>
  );
}
