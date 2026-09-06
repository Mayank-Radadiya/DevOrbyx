export interface AuditLogActor {
  id: string;
  email: string | null;
  name?: string | null;
  githubUsername?: string | null;
  avatarUrl?: string | null;
}

export interface AuditLogEntry {
  id: string;
  orgId?: string;
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: AuditLogActor | null;
}

export const AUDIT_LOG_PAGE_SIZE = 25;

export const ACTION_LABELS: Record<string, string> = {
  "member.invited": "Invited Member",
  "member.added": "Added Member",
  "member.joined": "Member Joined",
  "member.removed": "Removed Member",
  "member.role_updated": "Updated Member Role",
  "member.invite_revoked": "Revoked Invite",
  "guardrail.created": "Created Guardrail",
  "guardrail.updated": "Updated Guardrail",
  "guardrail.deleted": "Deleted Guardrail",
  "repo.activated": "Activated Repository",
  "repo.deactivated": "Deactivated Repository",
  "repo.updated": "Updated Repository",
  "billing.upgraded": "Upgraded Plan",
  "billing.downgraded": "Downgraded Plan",
  "run.created": "Started Run",
  "run.approved": "Approved Run",
  "run.rejected": "Rejected Run",
  "run.human_takeover": "Human Takeover",
  "run.cancelled": "Cancelled Run",
};

export function formatActionLabel(action: string): string {
  const known = ACTION_LABELS[action];
  if (known) return known;

  // ponytail: client-side category filter covers the fetched page only; move
  // filtering server-side (category query param on the API) if pages go sparse
  return action
    .split(/[._]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export const AUDIT_CATEGORIES: Array<{ value: string; label: string }> = [
  { value: "all", label: "All Actions" },
  { value: "billing", label: "Billing" },
  { value: "members", label: "Members" },
  { value: "guardrails", label: "Guardrails" },
  { value: "repos", label: "Repositories" },
  { value: "runs", label: "Runs" },
];

const CATEGORY_PREFIXES: Record<string, string> = {
  billing: "billing.",
  members: "member.",
  guardrails: "guardrail.",
  repos: "repo.",
  runs: "run.",
};

export function matchesCategory(action: string, category: string): boolean {
  if (!category || category === "all") return true;
  const prefix = CATEGORY_PREFIXES[category];
  return prefix ? action.startsWith(prefix) : true;
}

export function hasMetadata(log: Pick<AuditLogEntry, "metadata">): boolean {
  return Boolean(log.metadata && Object.keys(log.metadata).length > 0);
}

export function buildAuditLogsRequestUrl(orgId: string, page: number): string {
  return `/api/orgs/${orgId}/audit-logs?limit=${AUDIT_LOG_PAGE_SIZE}&page=${page}`;
}

export function buildAuditLogsExportUrl(orgId: string, days = 30): string {
  return `/api/orgs/${orgId}/audit-logs/export?days=${days}`;
}
