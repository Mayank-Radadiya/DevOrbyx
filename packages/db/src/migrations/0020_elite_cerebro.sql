CREATE TYPE "public"."guardrail_severity" AS ENUM('info', 'warning', 'strict');--> statement-breakpoint
CREATE TABLE "guardrails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"repo_id" uuid,
	"name" varchar(255) NOT NULL,
	"description" text NOT NULL,
	"severity" "guardrail_severity" DEFAULT 'warning' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "id" SET DEFAULT gen_random_uuid()::text;--> statement-breakpoint
ALTER TABLE "sessions" ALTER COLUMN "id" SET DEFAULT gen_random_uuid()::text;--> statement-breakpoint
ALTER TABLE "verifications" ALTER COLUMN "id" SET DEFAULT gen_random_uuid()::text;--> statement-breakpoint
ALTER TABLE "guardrails" ADD CONSTRAINT "guardrails_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardrails" ADD CONSTRAINT "guardrails_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guardrails_org_id_idx" ON "guardrails" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "guardrails_repo_id_idx" ON "guardrails" USING btree ("repo_id");--> statement-breakpoint
CREATE TRIGGER set_guardrails_updated_at BEFORE UPDATE ON "guardrails" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
ALTER TABLE "guardrails" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY guardrails_tenant_isolation_policy ON "guardrails"
  FOR ALL
  USING (org_id = current_app_org_id() OR current_app_org_id() IS NULL)
  WITH CHECK (org_id = current_app_org_id() OR current_app_org_id() IS NULL);