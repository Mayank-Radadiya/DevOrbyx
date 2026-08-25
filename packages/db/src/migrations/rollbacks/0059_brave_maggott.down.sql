DROP INDEX IF EXISTS "code_metrics_created_at_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "code_metrics_repo_id_idx";--> statement-breakpoint
ALTER TABLE "code_metrics" DROP CONSTRAINT IF EXISTS "code_metrics_repo_id_repos_id_fk";--> statement-breakpoint
DROP TABLE IF EXISTS "code_metrics";
