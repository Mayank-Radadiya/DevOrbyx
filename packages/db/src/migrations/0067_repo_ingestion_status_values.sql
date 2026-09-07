ALTER TYPE "public"."repo_ingestion_status" ADD VALUE IF NOT EXISTS 'in_progress';--> statement-breakpoint
ALTER TYPE "public"."repo_ingestion_status" ADD VALUE IF NOT EXISTS 'completed';--> statement-breakpoint
ALTER TYPE "public"."repo_ingestion_status" ADD VALUE IF NOT EXISTS 'failed';--> statement-breakpoint
ALTER TYPE "public"."repo_ingestion_status" ADD VALUE IF NOT EXISTS 'partial_success';
