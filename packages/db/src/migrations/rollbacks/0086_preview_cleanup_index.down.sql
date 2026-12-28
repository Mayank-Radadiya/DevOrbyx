DROP INDEX IF EXISTS "public"."runs_preview_cleanup_idx";
--> statement-breakpoint
ALTER TABLE "public"."runs" DROP COLUMN IF EXISTS "preview_teardown_retry_at";
