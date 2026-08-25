DROP POLICY IF EXISTS run_snapshots_tenant_isolation_policy ON "run_snapshots";
--> statement-breakpoint
DROP POLICY IF EXISTS agent_event_logs_tenant_isolation_policy ON "agent_event_logs";
--> statement-breakpoint
DROP POLICY IF EXISTS embeddings_tenant_isolation_policy ON "embeddings";
--> statement-breakpoint
DROP POLICY IF EXISTS model_configs_tenant_isolation_policy ON "model_configs";
--> statement-breakpoint
DROP POLICY IF EXISTS blast_radius_rules_tenant_isolation_policy ON "blast_radius_rules";
--> statement-breakpoint
DROP POLICY IF EXISTS no_go_zones_tenant_isolation_policy ON "no_go_zones";
--> statement-breakpoint
DROP POLICY IF EXISTS runs_tenant_isolation_policy ON "runs";
--> statement-breakpoint
DROP POLICY IF EXISTS issues_tenant_isolation_policy ON "issues";
--> statement-breakpoint
DROP POLICY IF EXISTS notifications_tenant_isolation_policy ON "notifications";
--> statement-breakpoint
DROP POLICY IF EXISTS byok_keys_tenant_isolation_policy ON "byok_keys";
--> statement-breakpoint
DROP POLICY IF EXISTS budget_caps_tenant_isolation_policy ON "budget_caps";
--> statement-breakpoint
DROP POLICY IF EXISTS org_memberships_tenant_isolation_policy ON "org_memberships";
--> statement-breakpoint
DROP POLICY IF EXISTS repos_tenant_isolation_policy ON "repos";
--> statement-breakpoint
DROP POLICY IF EXISTS orgs_tenant_isolation_policy ON "orgs";
--> statement-breakpoint

ALTER TABLE "notifications" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "notifications" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "embeddings" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "embeddings" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "byok_keys" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "byok_keys" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "model_configs" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "model_configs" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "budget_caps" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "budget_caps" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "blast_radius_rules" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "blast_radius_rules" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "no_go_zones" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "no_go_zones" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "run_snapshots" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "run_snapshots" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "agent_event_logs" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "agent_event_logs" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "runs" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "runs" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "issues" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "issues" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "org_memberships" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "org_memberships" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "repos" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "repos" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "orgs" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "orgs" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP FUNCTION IF EXISTS current_app_org_id() CASCADE;
--> statement-breakpoint

DROP INDEX IF EXISTS "embeddings_embedding_hnsw_idx";
--> statement-breakpoint
CREATE INDEX "embeddings_embedding_hnsw_idx" ON "embeddings" USING hnsw ("embedding" vector_cosine_ops);
