import type { RunReviewViewProps } from "./run-review-types";

const ACTIVE_ROLES = new Set(["owner", "maintainer", "contributor"]);
const DECIDER_ROLES = new Set(["owner", "maintainer"]);

/** Task 184: parses the CONFLICT_FILES::<json>::<msg> encoding (garbage → []). */
export function parseConflictFiles(reason: string | null | undefined): string[] {
  const PREFIX = "CONFLICT_FILES::";
  if (!reason?.startsWith(PREFIX)) return [];
  try {
    const parsed: unknown = JSON.parse(reason.slice(PREFIX.length).split("::", 1)[0]);
    return Array.isArray(parsed) ? parsed.filter((f): f is string => typeof f === "string") : [];
  } catch {
    return [];
  }
}

/** Derives action visibility from the viewer's organization role and run state. */
export function getRunReviewPermissions(
  userRole: RunReviewViewProps["userRole"],
  status: string,
  issueId: string | null
) {
  const canDecide = DECIDER_ROLES.has(userRole);
  const canParticipate = ACTIVE_ROLES.has(userRole);
  const awaiting = status === "awaiting_approval";
  const autoRejected = status === "auto_rejected";
  return {
    awaiting,
    autoRejected,
    canDecide,
    canParticipate,
    canSubmitDecision: awaiting && canDecide,
    canSteer: (awaiting || autoRejected) && canParticipate,
    canRerun: canDecide && issueId !== null,
  };
}
