CREATE TABLE "roi_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"pr_number" integer NOT NULL,
	"pr_title" text DEFAULT '' NOT NULL,
	"merged_at" timestamp with time zone,
	"run_id" uuid,
	"issue_id" uuid,
	"ai_cost_usd" numeric(10, 6) DEFAULT '0.000000' NOT NULL,
	"human_hours_saved" numeric(8, 2),
	"hourly_rate_usd" numeric(10, 2) DEFAULT '150.00' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roi_metrics_repo_id_pr_number_unique" UNIQUE("repo_id","pr_number")
);
--> statement-breakpoint
ALTER TABLE "roi_metrics" ADD CONSTRAINT "roi_metrics_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roi_metrics" ADD CONSTRAINT "roi_metrics_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roi_metrics" ADD CONSTRAINT "roi_metrics_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "roi_metrics_repo_id_idx" ON "roi_metrics" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "roi_metrics_created_at_idx" ON "roi_metrics" USING btree ("created_at");