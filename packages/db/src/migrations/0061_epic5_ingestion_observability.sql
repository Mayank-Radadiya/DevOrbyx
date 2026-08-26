ALTER TABLE "repos" ADD COLUMN "ingestion_error" text;--> statement-breakpoint
ALTER TABLE "agent_event_logs" ALTER COLUMN "run_id" DROP NOT NULL;
