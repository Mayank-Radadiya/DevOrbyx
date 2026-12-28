/**
 * Labels Devorbyx automation applies to GitHub issues it creates.
 *
 * - `devorbit-intake`: AI-drafted issue from zero-click email intake (Task 180).
 *   Removed on human confirm; triage deferred while present.
 * - `ci-failure` + `synthetic`: synthetic issue wrapping a CI failure for fix dispatch (Task 186).
 *   Never pushed to GitHub; lives in local issues table only.
 * - `devorbit`: agent PR marker (config-pr / create-pr). PRs, not issues.
 */
export const DEVORBIT_INTAKE_LABEL = "devorbit-intake";
export const CI_FAILURE_LABEL = "ci-failure";
export const SYNTHETIC_LABEL = "synthetic";
export const DEVORBIT_PR_LABEL = "devorbit";

export const CI_SYNTHETIC_LABELS = [CI_FAILURE_LABEL, SYNTHETIC_LABEL] as const;
