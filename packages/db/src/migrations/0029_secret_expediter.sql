CREATE TYPE "public"."ai_action_status" AS ENUM('approved', 'changes_requested', 'commented', 'triaged', 'spam');--> statement-breakpoint
CREATE TYPE "public"."ai_action_type" AS ENUM('pr_review', 'issue_triage');--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'approval_requested' BEFORE 'success';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'budget_exceeded' BEFORE 'success';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'run_completed' BEFORE 'success';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'run_failed' BEFORE 'success';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'takeover' BEFORE 'success';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'clarifying_question' BEFORE 'success';--> statement-breakpoint
CREATE TABLE "ai_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"repo_id" uuid NOT NULL,
	"action_type" "ai_action_type" NOT NULL,
	"github_number" integer NOT NULL,
	"github_url" varchar(1024) NOT NULL,
	"summary" text NOT NULL,
	"status" "ai_action_status" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_actions" ADD CONSTRAINT "ai_actions_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_actions" ADD CONSTRAINT "ai_actions_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_actions_org_id_created_at_idx" ON "ai_actions" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_actions_repo_id_created_at_idx" ON "ai_actions" USING btree ("repo_id","created_at");