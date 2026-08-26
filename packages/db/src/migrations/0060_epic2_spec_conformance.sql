ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'budget_exceeded' BEFORE 'guardrail_alert';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'run_completed' BEFORE 'guardrail_alert';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'run_failed' BEFORE 'guardrail_alert';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'takeover' BEFORE 'guardrail_alert';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE IF NOT EXISTS 'clarifying_question' BEFORE 'guardrail_alert';--> statement-breakpoint
DELETE FROM "agent_event_logs" WHERE "run_id" IS NULL;--> statement-breakpoint
UPDATE "runs" SET "model_name" = 'unassigned' WHERE "model_name" IS NULL;--> statement-breakpoint
ALTER TABLE "blast_radius_rules" DROP CONSTRAINT "blast_radius_rules_created_by_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "budget_caps" DROP CONSTRAINT "budget_caps_created_by_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "byok_keys" DROP CONSTRAINT "byok_keys_created_by_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "no_go_zones" DROP CONSTRAINT "no_go_zones_created_by_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "runs" DROP CONSTRAINT "runs_triggered_by_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "agent_event_logs" ALTER COLUMN "run_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "blast_radius_rules" ALTER COLUMN "created_by_user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_caps" ALTER COLUMN "created_by_user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "byok_keys" ALTER COLUMN "created_by_user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "no_go_zones" ALTER COLUMN "created_by_user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ALTER COLUMN "message" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "triggered_by_user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "model_name" SET DEFAULT 'unassigned';--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "model_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "blast_radius_rules" ADD CONSTRAINT "blast_radius_rules_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_caps" ADD CONSTRAINT "budget_caps_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "byok_keys" ADD CONSTRAINT "byok_keys_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "no_go_zones" ADD CONSTRAINT "no_go_zones_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_triggered_by_user_id_users_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE OR REPLACE FUNCTION block_agent_event_logs_mutation() RETURNS trigger AS $$
BEGIN
  IF current_setting('app.bypass_append_only', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF pg_trigger_depth() > 1 THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  RAISE EXCEPTION 'agent_event_logs is append-only: direct UPDATE/DELETE forbidden (set app.bypass_append_only=on to override)';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER agent_event_logs_append_only
BEFORE UPDATE OR DELETE ON "agent_event_logs"
FOR EACH ROW EXECUTE FUNCTION block_agent_event_logs_mutation();