export interface BudgetCapRow {
  id: string;
  capType: "per_issue" | "per_repo_monthly" | "per_org_monthly";
  capAmount: string;
  currentSpend: string;
  repoId: string | null;
  repoName: string | null;
  issueId: string | null;
  issueNumber: number | null;
  issueTitle: string | null;
}

export const CAP_TYPE_LABELS: Record<BudgetCapRow["capType"], string> = {
  per_issue: "Per issue",
  per_repo_monthly: "Per repo / monthly",
  per_org_monthly: "Org-wide / monthly",
};
