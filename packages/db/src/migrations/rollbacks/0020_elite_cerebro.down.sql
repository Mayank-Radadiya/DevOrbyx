DROP POLICY IF EXISTS guardrails_tenant_isolation_policy ON "guardrails";--> statement-breakpoint
DROP TRIGGER IF EXISTS set_guardrails_updated_at ON "guardrails";--> statement-breakpoint
DROP TABLE IF EXISTS "guardrails" CASCADE;--> statement-breakpoint
DROP TYPE IF EXISTS "guardrail_severity";
