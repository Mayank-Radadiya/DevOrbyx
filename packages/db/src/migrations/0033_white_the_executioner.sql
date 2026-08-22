CREATE TYPE "public"."guardrail_log_severity" AS ENUM('info', 'warning', 'critical');--> statement-breakpoint
CREATE TABLE "guardrail_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"repo_id" uuid NOT NULL,
	"guardrail_id" uuid NOT NULL,
	"pull_request_number" integer NOT NULL,
	"file_path" varchar(1024) NOT NULL,
	"severity" "guardrail_log_severity" NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "guardrail_logs" ADD CONSTRAINT "guardrail_logs_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardrail_logs" ADD CONSTRAINT "guardrail_logs_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardrail_logs" ADD CONSTRAINT "guardrail_logs_guardrail_id_guardrails_id_fk" FOREIGN KEY ("guardrail_id") REFERENCES "public"."guardrails"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guardrail_logs_org_id_created_at_idx" ON "guardrail_logs" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "guardrail_logs_guardrail_id_idx" ON "guardrail_logs" USING btree ("guardrail_id");--> statement-breakpoint
CREATE INDEX "guardrail_logs_repo_id_idx" ON "guardrail_logs" USING btree ("repo_id");