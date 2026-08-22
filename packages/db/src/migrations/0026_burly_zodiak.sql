CREATE TABLE "org_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"active_repos" integer DEFAULT 0 NOT NULL,
	"monthly_pr_reviews" integer DEFAULT 0 NOT NULL,
	"monthly_chat_queries" integer DEFAULT 0 NOT NULL,
	"billing_cycle_start" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "org_usage_org_id_unique" UNIQUE("org_id")
);
--> statement-breakpoint
ALTER TABLE "org_usage" ADD CONSTRAINT "org_usage_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "org_usage_org_id_idx" ON "org_usage" USING btree ("org_id");--> statement-breakpoint
INSERT INTO "org_usage" ("org_id", "billing_cycle_start")
SELECT "id", "created_at" FROM "orgs"
ON CONFLICT ("org_id") DO NOTHING;