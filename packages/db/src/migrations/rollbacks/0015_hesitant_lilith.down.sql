DROP INDEX IF EXISTS "runs_status_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "runs_issue_id_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "runs_repo_id_created_at_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "repos_org_id_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "org_memberships_user_id_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "notifications_org_id_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "model_configs_repo_id_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "byok_keys_org_id_idx";
--> statement-breakpoint
ALTER TABLE "runs" DROP CONSTRAINT IF EXISTS "runs_triggered_by_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "triggered_by_user_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_triggered_by_user_id_users_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
