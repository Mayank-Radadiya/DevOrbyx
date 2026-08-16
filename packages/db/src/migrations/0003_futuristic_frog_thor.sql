CREATE TYPE "public"."repo_ingestion_status" AS ENUM('pending', 'indexing', 'ready', 'error');--> statement-breakpoint
CREATE TABLE "repos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"github_repo_id" varchar(255) NOT NULL,
	"full_name" varchar(255) NOT NULL,
	"default_branch" varchar(255) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"ingestion_status" "repo_ingestion_status" DEFAULT 'pending' NOT NULL,
	"test_command" text,
	"lint_command" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "repos_github_repo_id_unique" UNIQUE("github_repo_id")
);
--> statement-breakpoint
ALTER TABLE "repos" ADD CONSTRAINT "repos_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;