DROP INDEX IF EXISTS "agent_event_logs_org_timestamp_idx";
--> statement-breakpoint
ALTER TABLE "agent_event_logs" DROP CONSTRAINT IF EXISTS "agent_event_logs_repo_id_repos_id_fk";
--> statement-breakpoint
ALTER TABLE "agent_event_logs" DROP CONSTRAINT IF EXISTS "agent_event_logs_org_id_orgs_id_fk";
--> statement-breakpoint
ALTER TABLE "agent_event_logs" DROP COLUMN IF EXISTS "repo_id";
--> statement-breakpoint
ALTER TABLE "agent_event_logs" DROP COLUMN IF EXISTS "org_id";
--> statement-breakpoint
ALTER TABLE "agent_event_logs" ALTER COLUMN "run_id" SET NOT NULL;
