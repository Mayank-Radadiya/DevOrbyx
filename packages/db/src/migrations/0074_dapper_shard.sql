CREATE TABLE "pull_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"pr_number" integer NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"state" varchar(32) DEFAULT 'open' NOT NULL,
	"merged" boolean DEFAULT false NOT NULL,
	"merged_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"author_github_username" varchar(255) NOT NULL,
	"author_user_id" uuid,
	"issue_id" uuid,
	"run_id" uuid,
	"is_ai_assisted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pull_requests_repo_id_pr_number_unique" UNIQUE("repo_id","pr_number")
);
--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "assignee_github_username" varchar(255);--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "assignee_user_id" uuid;--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "is_private" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD CONSTRAINT "pull_requests_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD CONSTRAINT "pull_requests_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD CONSTRAINT "pull_requests_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pull_requests" ADD CONSTRAINT "pull_requests_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pull_requests_repo_id_idx" ON "pull_requests" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "pull_requests_author_user_id_idx" ON "pull_requests" USING btree ("author_user_id");--> statement-breakpoint
CREATE INDEX "pull_requests_author_github_username_idx" ON "pull_requests" USING btree ("author_github_username");--> statement-breakpoint
CREATE INDEX "pull_requests_run_id_idx" ON "pull_requests" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "pull_requests_issue_id_idx" ON "pull_requests" USING btree ("issue_id");--> statement-breakpoint
CREATE INDEX "pull_requests_merged_idx" ON "pull_requests" USING btree ("merged");--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_assignee_user_id_users_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issues_assignee_user_id_idx" ON "issues" USING btree ("assignee_user_id");--> statement-breakpoint
CREATE INDEX "issues_assignee_github_username_idx" ON "issues" USING btree ("assignee_github_username");