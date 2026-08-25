CREATE TABLE "code_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"pr_number" integer NOT NULL,
	"lines_added" integer DEFAULT 0 NOT NULL,
	"lines_deleted" integer DEFAULT 0 NOT NULL,
	"review_duration_minutes" integer,
	"is_revert" boolean DEFAULT false NOT NULL,
	"is_bot" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "code_metrics_repo_id_pr_number_unique" UNIQUE("repo_id","pr_number")
);
--> statement-breakpoint
ALTER TABLE "code_metrics" ADD CONSTRAINT "code_metrics_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "code_metrics_repo_id_idx" ON "code_metrics" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "code_metrics_created_at_idx" ON "code_metrics" USING btree ("created_at");