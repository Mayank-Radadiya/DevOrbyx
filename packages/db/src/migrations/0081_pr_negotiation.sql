ALTER TYPE "public"."chunk_type" ADD VALUE IF NOT EXISTS 'standing_rule';--> statement-breakpoint
CREATE TABLE "pr_negotiation_queue" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"repo_id" uuid NOT NULL,
	"pr_number" integer NOT NULL,
	"comment_github_id" varchar(64) NOT NULL UNIQUE,
	"comment_body" text NOT NULL,
	"comment_author" varchar(255) NOT NULL,
	"comment_url" text,
	"status" varchar(32) DEFAULT 'queued' NOT NULL,
	"run_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pr_negotiation_queue_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "pr_negotiation_queue_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "pr_negotiation_queue_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX "pr_negotiation_queue_repo_id_status_idx" ON "pr_negotiation_queue" USING btree ("repo_id","status");--> statement-breakpoint
CREATE INDEX "pr_negotiation_queue_status_created_at_idx" ON "pr_negotiation_queue" USING btree ("status","created_at");
