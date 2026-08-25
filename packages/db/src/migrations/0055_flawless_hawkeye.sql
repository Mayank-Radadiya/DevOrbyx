CREATE TYPE "public"."custom_rule_severity" AS ENUM('low', 'medium', 'high', 'critical');--> statement-breakpoint
CREATE TYPE "public"."guardrail_log_source" AS ENUM('ai', 'custom_rule');--> statement-breakpoint
CREATE TYPE "public"."leaked_secret_status" AS ENUM('open', 'resolved', 'false_positive');--> statement-breakpoint
CREATE TABLE "custom_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" varchar(255) NOT NULL,
	"description" text NOT NULL,
	"regex_pattern" varchar(1024) NOT NULL,
	"file_glob" varchar(255) DEFAULT '*' NOT NULL,
	"severity" "custom_rule_severity" DEFAULT 'medium' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leaked_secrets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"repo_id" uuid NOT NULL,
	"commit_sha" varchar(40) NOT NULL,
	"file_path" varchar(1024) NOT NULL,
	"line_number" integer NOT NULL,
	"secret_type" varchar(64) NOT NULL,
	"secret_hint" varchar(32),
	"status" "leaked_secret_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "guardrail_logs" ALTER COLUMN "guardrail_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "guardrail_logs" ALTER COLUMN "pull_request_number" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "guardrail_logs" ADD COLUMN "custom_rule_id" uuid;--> statement-breakpoint
ALTER TABLE "guardrail_logs" ADD COLUMN "source" "guardrail_log_source" DEFAULT 'ai' NOT NULL;--> statement-breakpoint
ALTER TABLE "custom_rules" ADD CONSTRAINT "custom_rules_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leaked_secrets" ADD CONSTRAINT "leaked_secrets_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leaked_secrets" ADD CONSTRAINT "leaked_secrets_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "custom_rules_org_id_idx" ON "custom_rules" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "custom_rules_org_id_is_active_idx" ON "custom_rules" USING btree ("org_id","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "leaked_secrets_repo_file_line_type_idx" ON "leaked_secrets" USING btree ("repo_id","file_path","line_number","secret_type");--> statement-breakpoint
CREATE INDEX "leaked_secrets_org_id_idx" ON "leaked_secrets" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "leaked_secrets_repo_status_idx" ON "leaked_secrets" USING btree ("repo_id","status");--> statement-breakpoint
ALTER TABLE "guardrail_logs" ADD CONSTRAINT "guardrail_logs_custom_rule_id_custom_rules_id_fk" FOREIGN KEY ("custom_rule_id") REFERENCES "public"."custom_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guardrail_logs_custom_rule_id_idx" ON "guardrail_logs" USING btree ("custom_rule_id");