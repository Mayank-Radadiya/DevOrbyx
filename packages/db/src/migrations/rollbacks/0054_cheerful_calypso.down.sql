DROP POLICY IF EXISTS org_api_keys_tenant_isolation_policy ON "org_api_keys";
--> statement-breakpoint
DROP TABLE IF EXISTS "org_api_keys" CASCADE;
