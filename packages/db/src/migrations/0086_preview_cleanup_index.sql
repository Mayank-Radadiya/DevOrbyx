ALTER TABLE "public"."runs"
  ADD COLUMN IF NOT EXISTS "preview_teardown_retry_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "runs_preview_cleanup_idx"
  ON "public"."runs" USING btree ("preview_created_at", "id")
  WHERE "preview_created_at" IS NOT NULL
    AND "preview_status" IN ('active', 'pending', 'failed', 'teardown_pending');
