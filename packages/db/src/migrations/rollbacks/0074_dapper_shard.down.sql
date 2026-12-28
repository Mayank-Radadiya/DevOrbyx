DROP TABLE IF EXISTS "pull_requests" CASCADE;
--> statement-breakpoint
ALTER TABLE "issues" DROP COLUMN IF EXISTS "assignee_github_username";
--> statement-breakpoint
ALTER TABLE "issues" DROP COLUMN IF EXISTS "assignee_user_id";
--> statement-breakpoint
ALTER TABLE "issues" DROP COLUMN IF EXISTS "closed_at";
--> statement-breakpoint
ALTER TABLE "repos" DROP COLUMN IF EXISTS "is_private";
