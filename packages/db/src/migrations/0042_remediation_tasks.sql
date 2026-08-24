CREATE TYPE "public"."remediation_task_status" AS ENUM('pending', 'generating', 'committed', 'failed');--> statement-breakpoint
CREATE TABLE "remediation_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"repo_id" uuid NOT NULL,
	"guardrail_log_id" uuid NOT NULL,
	"status" "remediation_task_status" DEFAULT 'pending' NOT NULL,
	"pr_url" varchar(2048),
	"pr_number" integer,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "remediation_tasks" ADD CONSTRAINT "remediation_tasks_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remediation_tasks" ADD CONSTRAINT "remediation_tasks_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remediation_tasks" ADD CONSTRAINT "remediation_tasks_guardrail_log_id_guardrail_logs_id_fk" FOREIGN KEY ("guardrail_log_id") REFERENCES "public"."guardrail_logs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "remediation_tasks_org_id_idx" ON "remediation_tasks" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "remediation_tasks_repo_id_created_at_idx" ON "remediation_tasks" USING btree ("repo_id","created_at");--> statement-breakpoint
CREATE INDEX "remediation_tasks_guardrail_log_id_idx" ON "remediation_tasks" USING btree ("guardrail_log_id");--> statement-breakpoint
CREATE UNIQUE INDEX "remediation_tasks_guardrail_log_id_unique" ON "remediation_tasks" USING btree ("guardrail_log_id");
