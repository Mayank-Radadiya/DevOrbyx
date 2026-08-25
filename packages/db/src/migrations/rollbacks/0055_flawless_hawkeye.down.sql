DROP TABLE IF EXISTS "leaked_secrets" CASCADE;
--> statement-breakpoint
ALTER TABLE "guardrail_logs" DROP CONSTRAINT IF EXISTS "guardrail_logs_custom_rule_id_custom_rules_id_fk";
--> statement-breakpoint
DROP INDEX IF EXISTS "guardrail_logs_custom_rule_id_idx";
--> statement-breakpoint
ALTER TABLE "guardrail_logs" DROP COLUMN IF EXISTS "source";
--> statement-breakpoint
ALTER TABLE "guardrail_logs" DROP COLUMN IF EXISTS "custom_rule_id";
--> statement-breakpoint
DROP TABLE IF EXISTS "custom_rules" CASCADE;
--> statement-breakpoint
DROP TYPE IF EXISTS "public"."leaked_secret_status";
--> statement-breakpoint
DROP TYPE IF EXISTS "public"."guardrail_log_source";
--> statement-breakpoint
DROP TYPE IF EXISTS "public"."custom_rule_severity";
