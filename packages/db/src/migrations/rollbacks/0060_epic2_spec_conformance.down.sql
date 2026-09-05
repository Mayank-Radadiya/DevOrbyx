-- Rollback for 0060_epic2_spec_conformance
-- Restores pre-0060 state: nullable actor columns + ON DELETE SET NULL FKs.
-- NOTE: enum values added forward (budget_exceeded, run_completed, run_failed,
-- takeover, clarifying_question) are intentionally NOT removed: Postgres does not
-- support dropping enum values in use. Data backfills (agent_event_logs DELETE,
-- runs.model_name UPDATE) are irreversible and are not replayed.
DROP TRIGGER IF EXISTS agent_event_logs_append_only ON "agent_event_logs";--> statement-breakpoint
DROP FUNCTION IF EXISTS block_agent_event_logs_mutation();--> statement-breakpoint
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
ALTER TABLE "agent_event_logs" ALTER COLUMN "run_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "blast_radius_rules" ALTER COLUMN "created_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_caps" ALTER COLUMN "created_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "byok_keys" ALTER COLUMN "created_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "no_go_zones" ALTER COLUMN "created_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ALTER COLUMN "message" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "triggered_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "model_name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "model_name" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "email" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "blast_radius_rules" ADD CONSTRAINT "blast_radius_rules_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_caps" ADD CONSTRAINT "budget_caps_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "byok_keys" ADD CONSTRAINT "byok_keys_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "no_go_zones" ADD CONSTRAINT "no_go_zones_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_triggered_by_user_id_users_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
