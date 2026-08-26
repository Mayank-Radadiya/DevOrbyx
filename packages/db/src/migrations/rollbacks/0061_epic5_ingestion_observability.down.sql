-- Rollback for 0061_epic5_ingestion_observability
-- SET NOT NULL requires zero NULL run_id rows; verify before running:
--   SELECT count(*) FROM "agent_event_logs" WHERE "run_id" IS NULL;
ALTER TABLE "agent_event_logs" ALTER COLUMN "run_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "repos" DROP COLUMN "ingestion_error";
