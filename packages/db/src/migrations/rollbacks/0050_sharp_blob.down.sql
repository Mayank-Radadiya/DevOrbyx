DROP INDEX IF EXISTS "budget_caps_per_issue_unique_idx";
--> statement-breakpoint
ALTER TABLE "budget_caps" DROP CONSTRAINT IF EXISTS "budget_caps_issue_id_issues_id_fk";
--> statement-breakpoint
ALTER TABLE "budget_caps" DROP COLUMN IF EXISTS "issue_id";
