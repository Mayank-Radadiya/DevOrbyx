CREATE TABLE "no_go_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"file_pattern" text NOT NULL,
	"created_by_user_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "no_go_zones_repo_id_file_pattern_unique" UNIQUE("repo_id","file_pattern")
);
--> statement-breakpoint
ALTER TABLE "no_go_zones" ADD CONSTRAINT "no_go_zones_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "no_go_zones" ADD CONSTRAINT "no_go_zones_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;