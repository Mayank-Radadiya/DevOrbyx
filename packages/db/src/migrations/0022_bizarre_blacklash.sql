CREATE TABLE "pr_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"repo_id" uuid NOT NULL,
	"pr_number" integer NOT NULL,
	"head_sha" varchar(40) NOT NULL,
	"approval_status" varchar(16) DEFAULT 'COMMENT' NOT NULL,
	"summary" text NOT NULL,
	"inline_comments_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pr_reviews_repo_id_pr_number_head_sha_unique" UNIQUE("repo_id","pr_number","head_sha")
);
--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "ai_pr_review_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "pr_reviews" ADD CONSTRAINT "pr_reviews_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pr_reviews" ADD CONSTRAINT "pr_reviews_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pr_reviews_org_id_idx" ON "pr_reviews" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "pr_reviews_repo_id_created_at_idx" ON "pr_reviews" USING btree ("repo_id","created_at");--> statement-breakpoint
ALTER TABLE "pr_reviews" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY pr_reviews_tenant_isolation_policy ON "pr_reviews"
  FOR ALL
  USING (org_id = current_app_org_id() OR current_app_org_id() IS NULL)
  WITH CHECK (org_id = current_app_org_id() OR current_app_org_id() IS NULL);