CREATE TABLE "deployments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"environment" varchar(32) NOT NULL,
	"deployed_at" timestamp with time zone NOT NULL,
	"commit_sha" varchar(40) NOT NULL,
	CONSTRAINT "deployments_repo_env_sha_deployed_at_unique" UNIQUE("repo_id","environment","commit_sha","deployed_at")
);
--> statement-breakpoint
CREATE TABLE "lead_times" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"pr_number" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"merged_at" timestamp with time zone NOT NULL,
	"lead_time_minutes" integer NOT NULL,
	CONSTRAINT "lead_times_repo_id_pr_number_unique" UNIQUE("repo_id","pr_number")
);
--> statement-breakpoint
ALTER TABLE "deployments" ADD CONSTRAINT "deployments_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_times" ADD CONSTRAINT "lead_times_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deployments_repo_id_idx" ON "deployments" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "deployments_deployed_at_idx" ON "deployments" USING btree ("deployed_at");--> statement-breakpoint
CREATE INDEX "lead_times_repo_id_idx" ON "lead_times" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "lead_times_merged_at_idx" ON "lead_times" USING btree ("merged_at");