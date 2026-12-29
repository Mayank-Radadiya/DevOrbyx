import type { StepEvidence, StepState } from "./run-track";

export const scenarios = {
  safe: { label: "Safe change", end: 6, verdict: "PR created", file: "test/hooks/retry.ts" },
  scope: { label: "No-Go Zone", end: 2, verdict: "Blocked by a No-Go Zone", file: "infra/prod/api.yaml" },
  budget: { label: "Over budget", end: 4, verdict: "Paused at the monthly cap", file: "src/queue/backoff.ts" },
  drift: { label: "Diff drift", end: 5, verdict: "Blocked by diff drift", file: "src/hooks/timeout.ts" },
} as const;
export type Scenario = keyof typeof scenarios;
export const choices = Object.entries(scenarios).map(([value, { label }]) => ({ value: value as Scenario, label }));

/** Returns the synthetic evidence associated with a demo stage and verdict. */
export function exampleEvidence(scenario: Scenario, state: StepState, index: number): StepEvidence {
  const { file } = scenarios[scenario];
  const path = { label: "Proposed file", value: file, code: true };
  if (index === 0) return { title: "Orchard Lab", fields: [{ label: "Dispatched by", value: "Ivo Chen" }] };
  if (index === 1) return { title: "One file in scope", fields: [path] };
  if (index === 2) return state === "blocked"
    ? { title: "Production path is protected", description: "Scope rule scope-01 forbids edits matching infra/prod/**.", fields: [path, { label: "Sandbox spend", value: "$0.00" }] }
    : { title: state === "running" ? "Checking the proposed path" : "Proposed path is allowed", fields: [path] };
  if (index === 3) return {
    title: state === "waiting" ? "Human review required" : "Proposed edit approved",
    fields: [{ label: "Reviewer", value: "Mina Patel" }, path],
  };
  if (index === 4) return {
    title: scenario === "budget"
      ? (state === "blocked" ? "Monthly cap reached" : "Applying the monthly cap")
      : (state === "running" ? "Sandbox testing" : "Sandbox execution finished"),
    fields: [path],
  };
  const drift = scenario === "drift";
  if (index === 5 && state === "running") return { title: "Comparing the observed diff to the approved paths", fields: [path] };
  return {
    title: drift ? "Change outside approved scope" : index === 6 ? "Approved scope verified" : "Actual diff stays in scope",
    description: drift ? "Rule drift-04 blocked the pull request." : index === 6 ? "Gate 2 passed and the agent opened the pull request." : undefined,
    diff: {
      filename: drift ? "src/auth/session.ts" : file,
      type: drift ? "Observed drift" : index === 6 ? "Verified change" : "Observed change",
      lines: [
        { kind: "delete", text: drift ? "const ttlMinutes = 30" : "expect(attempts).toBe(5)", oldNumber: drift ? 64 : 42 },
        { kind: "add", text: drift ? "const ttlMinutes = 90" : "expect(attempts).toBe(3)", newNumber: drift ? 64 : 42 },
      ],
    },
  };
}
