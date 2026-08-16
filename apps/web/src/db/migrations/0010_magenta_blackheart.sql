CREATE TYPE "public"."budget_cap_type" AS ENUM('per_issue', 'per_repo_monthly', 'per_org_monthly');--> statement-breakpoint
CREATE TABLE "budget_caps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"repo_id" uuid,
	"cap_type" "budget_cap_type" NOT NULL,
	"cap_amount" numeric(10, 2) NOT NULL,
	"current_spend" numeric(10, 6) DEFAULT '0.000000' NOT NULL,
	"period_start" timestamp with time zone,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_caps_org_id_repo_id_cap_type_unique" UNIQUE("org_id","repo_id","cap_type")
);
--> statement-breakpoint
ALTER TABLE "budget_caps" ADD CONSTRAINT "budget_caps_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_caps" ADD CONSTRAINT "budget_caps_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_caps" ADD CONSTRAINT "budget_caps_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "budget_caps_org_id_cap_type_null_repo_idx" ON "budget_caps" USING btree ("org_id","cap_type") WHERE repo_id IS NULL;