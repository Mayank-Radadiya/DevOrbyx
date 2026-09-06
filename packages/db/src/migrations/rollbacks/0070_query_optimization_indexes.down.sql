DROP INDEX IF EXISTS "agent_event_logs_run_id_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "runs_org_id_status_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "runs_org_id_idx";--> statement-breakpoint
ALTER TABLE "runs" DROP CONSTRAINT IF EXISTS "runs_org_id_orgs_id_fk";--> statement-breakpoint
ALTER TABLE "runs" DROP COLUMN IF EXISTS "org_id";
