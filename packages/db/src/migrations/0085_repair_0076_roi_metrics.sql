-- Drizzle can skip 0076 when upgrading past 0075 because 0076 has an older journal timestamp.
-- Define columns separately so the same guarded additions work on an existing table.
CREATE TABLE IF NOT EXISTS "public"."roi_metrics" ();
--> statement-breakpoint
ALTER TABLE "public"."roi_metrics"
  ADD COLUMN IF NOT EXISTS "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  ADD COLUMN IF NOT EXISTS "repo_id" uuid NOT NULL,
  ADD COLUMN IF NOT EXISTS "pr_number" integer NOT NULL,
  ADD COLUMN IF NOT EXISTS "pr_title" text DEFAULT '' NOT NULL,
  ADD COLUMN IF NOT EXISTS "merged_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "run_id" uuid,
  ADD COLUMN IF NOT EXISTS "issue_id" uuid,
  ADD COLUMN IF NOT EXISTS "ai_cost_usd" numeric(10, 6) DEFAULT '0.000000' NOT NULL,
  ADD COLUMN IF NOT EXISTS "human_hours_saved" numeric(8, 2),
  ADD COLUMN IF NOT EXISTS "hourly_rate_usd" numeric(10, 2) DEFAULT '150.00' NOT NULL,
  ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone DEFAULT now() NOT NULL;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.roi_metrics'::regclass AND conname = 'roi_metrics_pkey'
  ) THEN
    ALTER TABLE "public"."roi_metrics"
      ADD CONSTRAINT "roi_metrics_pkey" PRIMARY KEY ("id");
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.roi_metrics'::regclass AND conname = 'roi_metrics_repo_id_pr_number_unique'
  ) THEN
    ALTER TABLE "public"."roi_metrics"
      ADD CONSTRAINT "roi_metrics_repo_id_pr_number_unique" UNIQUE ("repo_id", "pr_number");
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.roi_metrics'::regclass AND conname = 'roi_metrics_repo_id_repos_id_fk'
  ) THEN
    ALTER TABLE "public"."roi_metrics"
      ADD CONSTRAINT "roi_metrics_repo_id_repos_id_fk" FOREIGN KEY ("repo_id")
      REFERENCES "public"."repos"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.roi_metrics'::regclass AND conname = 'roi_metrics_run_id_runs_id_fk'
  ) THEN
    ALTER TABLE "public"."roi_metrics"
      ADD CONSTRAINT "roi_metrics_run_id_runs_id_fk" FOREIGN KEY ("run_id")
      REFERENCES "public"."runs"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.roi_metrics'::regclass AND conname = 'roi_metrics_issue_id_issues_id_fk'
  ) THEN
    ALTER TABLE "public"."roi_metrics"
      ADD CONSTRAINT "roi_metrics_issue_id_issues_id_fk" FOREIGN KEY ("issue_id")
      REFERENCES "public"."issues"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
  END IF;
END;
$$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roi_metrics_repo_id_idx"
  ON "public"."roi_metrics" USING btree ("repo_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roi_metrics_created_at_idx"
  ON "public"."roi_metrics" USING btree ("created_at");
