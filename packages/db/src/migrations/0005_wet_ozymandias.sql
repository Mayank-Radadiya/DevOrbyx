CREATE TYPE "public"."run_status" AS ENUM('queued', 'plan_generating', 'plan_generated', 'gate_a_checking', 'auto_rejected', 'awaiting_approval', 'rejected', 'approved', 'sandbox_provisioning', 'executing', 'paused_budget_exceeded', 'gate_b_checking', 'paused_rogue_agent_rollback', 'testing', 'test_failed', 'pr_opening', 'pr_opened', 'sandbox_teardown', 'completed', 'cancelled', 'human_takeover');--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"issue_id" uuid NOT NULL,
	"triggered_by_user_id" uuid NOT NULL,
	"approved_by_user_id" uuid,
	"status" "run_status" DEFAULT 'queued' NOT NULL,
	"temporal_workflow_id" text,
	"plan" jsonb,
	"plan_edit_history" jsonb,
	"rejection_reason" text,
	"pr_url" text,
	"pr_number" integer,
	"branch_name" text,
	"sandbox_id" text,
	"model_name" varchar(64),
	"total_cost" numeric(10, 6) DEFAULT '0.000000' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_triggered_by_user_id_users_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;