CREATE TYPE "public"."ci_failure_status" AS ENUM('unresolved', 'fixing', 'resolved');--> statement-breakpoint
CREATE TABLE "ci_failures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"external_run_id" varchar(255) NOT NULL,
	"event_type" varchar(32) NOT NULL,
	"job_name" varchar(255),
	"commit_sha" varchar(40) NOT NULL,
	"branch_name" varchar(255),
	"log_url" varchar(2048),
	"status" "ci_failure_status" DEFAULT 'unresolved' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ci_failures" ADD CONSTRAINT "ci_failures_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ci_failures_external_run_id_unique" ON "ci_failures" USING btree ("external_run_id");--> statement-breakpoint
CREATE INDEX "ci_failures_repo_id_idx" ON "ci_failures" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "ci_failures_repo_status_idx" ON "ci_failures" USING btree ("repo_id","status");