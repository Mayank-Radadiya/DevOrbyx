CREATE TABLE "repo_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"date" timestamp with time zone NOT NULL,
	"total_pr_reviews" integer DEFAULT 0 NOT NULL,
	"approved_prs" integer DEFAULT 0 NOT NULL,
	"ai_approval_rate" numeric(5, 2) DEFAULT '0' NOT NULL,
	"total_guardrail_violations" integer DEFAULT 0 NOT NULL,
	"critical_violations" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "repo_metrics_repo_id_date_unique" UNIQUE("repo_id","date")
);
--> statement-breakpoint
ALTER TABLE "repo_metrics" ADD CONSTRAINT "repo_metrics_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "repo_metrics_repo_id_idx" ON "repo_metrics" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "repo_metrics_date_idx" ON "repo_metrics" USING btree ("date");
