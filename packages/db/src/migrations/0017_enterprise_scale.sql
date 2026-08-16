-- 1. Helper function for reading session organization context
CREATE OR REPLACE FUNCTION current_app_org_id()
RETURNS uuid AS $$
BEGIN
  RETURN NULLIF(current_setting('app.current_org_id', true), '')::uuid;
END;
$$ LANGUAGE plpgsql STABLE;
--> statement-breakpoint

-- 2. Create Application Role (devorbyx_app) for RLS Enforcement
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'devorbyx_app') THEN
    CREATE ROLE devorbyx_app WITH LOGIN NOINHERIT;
  END IF;
  GRANT USAGE ON SCHEMA public TO devorbyx_app;
  GRANT ALL ON ALL TABLES IN SCHEMA public TO devorbyx_app;
  GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO devorbyx_app;
  GRANT ALL ON ALL ROUTINES IN SCHEMA public TO devorbyx_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO devorbyx_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO devorbyx_app;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO devorbyx_app;
END $$;
--> statement-breakpoint

-- 3. HNSW Index Hyperparameter Tuning (m=24, ef_construction=128)
DROP INDEX IF EXISTS "embeddings_embedding_hnsw_idx";
--> statement-breakpoint
CREATE INDEX "embeddings_embedding_hnsw_idx" ON "embeddings" USING hnsw ("embedding" vector_cosine_ops) WITH (m = 24, ef_construction = 128);
--> statement-breakpoint

-- 4. Enable Row-Level Security on Core Multi-Tenant Tables
ALTER TABLE "orgs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "repos" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "org_memberships" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "issues" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "agent_event_logs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "run_snapshots" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "no_go_zones" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "blast_radius_rules" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "budget_caps" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "model_configs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "byok_keys" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "embeddings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- 5. Multi-Tenant RLS Policies

-- Direct Organization Scoped Policies
CREATE POLICY orgs_tenant_isolation_policy ON "orgs"
  FOR ALL
  USING (id = current_app_org_id() OR current_app_org_id() IS NULL)
  WITH CHECK (id = current_app_org_id() OR current_app_org_id() IS NULL);
--> statement-breakpoint

CREATE POLICY repos_tenant_isolation_policy ON "repos"
  FOR ALL
  USING (org_id = current_app_org_id() OR current_app_org_id() IS NULL)
  WITH CHECK (org_id = current_app_org_id() OR current_app_org_id() IS NULL);
--> statement-breakpoint

CREATE POLICY org_memberships_tenant_isolation_policy ON "org_memberships"
  FOR ALL
  USING (org_id = current_app_org_id() OR current_app_org_id() IS NULL)
  WITH CHECK (org_id = current_app_org_id() OR current_app_org_id() IS NULL);
--> statement-breakpoint

CREATE POLICY budget_caps_tenant_isolation_policy ON "budget_caps"
  FOR ALL
  USING (org_id = current_app_org_id() OR current_app_org_id() IS NULL)
  WITH CHECK (org_id = current_app_org_id() OR current_app_org_id() IS NULL);
--> statement-breakpoint

CREATE POLICY byok_keys_tenant_isolation_policy ON "byok_keys"
  FOR ALL
  USING (org_id = current_app_org_id() OR current_app_org_id() IS NULL)
  WITH CHECK (org_id = current_app_org_id() OR current_app_org_id() IS NULL);
--> statement-breakpoint

CREATE POLICY notifications_tenant_isolation_policy ON "notifications"
  FOR ALL
  USING (org_id = current_app_org_id() OR current_app_org_id() IS NULL)
  WITH CHECK (org_id = current_app_org_id() OR current_app_org_id() IS NULL);
--> statement-breakpoint

-- Repository Child Entities Scoped Policies
CREATE POLICY issues_tenant_isolation_policy ON "issues"
  FOR ALL
  USING (
    repo_id IN (SELECT id FROM "repos" WHERE org_id = current_app_org_id())
    OR current_app_org_id() IS NULL
  )
  WITH CHECK (
    repo_id IN (SELECT id FROM "repos" WHERE org_id = current_app_org_id())
    OR current_app_org_id() IS NULL
  );
--> statement-breakpoint

CREATE POLICY runs_tenant_isolation_policy ON "runs"
  FOR ALL
  USING (
    repo_id IN (SELECT id FROM "repos" WHERE org_id = current_app_org_id())
    OR current_app_org_id() IS NULL
  )
  WITH CHECK (
    repo_id IN (SELECT id FROM "repos" WHERE org_id = current_app_org_id())
    OR current_app_org_id() IS NULL
  );
--> statement-breakpoint

CREATE POLICY no_go_zones_tenant_isolation_policy ON "no_go_zones"
  FOR ALL
  USING (
    repo_id IN (SELECT id FROM "repos" WHERE org_id = current_app_org_id())
    OR current_app_org_id() IS NULL
  )
  WITH CHECK (
    repo_id IN (SELECT id FROM "repos" WHERE org_id = current_app_org_id())
    OR current_app_org_id() IS NULL
  );
--> statement-breakpoint

CREATE POLICY blast_radius_rules_tenant_isolation_policy ON "blast_radius_rules"
  FOR ALL
  USING (
    repo_id IN (SELECT id FROM "repos" WHERE org_id = current_app_org_id())
    OR current_app_org_id() IS NULL
  )
  WITH CHECK (
    repo_id IN (SELECT id FROM "repos" WHERE org_id = current_app_org_id())
    OR current_app_org_id() IS NULL
  );
--> statement-breakpoint

CREATE POLICY model_configs_tenant_isolation_policy ON "model_configs"
  FOR ALL
  USING (
    repo_id IN (SELECT id FROM "repos" WHERE org_id = current_app_org_id())
    OR current_app_org_id() IS NULL
  )
  WITH CHECK (
    repo_id IN (SELECT id FROM "repos" WHERE org_id = current_app_org_id())
    OR current_app_org_id() IS NULL
  );
--> statement-breakpoint

CREATE POLICY embeddings_tenant_isolation_policy ON "embeddings"
  FOR ALL
  USING (
    repo_id IN (SELECT id FROM "repos" WHERE org_id = current_app_org_id())
    OR current_app_org_id() IS NULL
  );
--> statement-breakpoint

-- Execution Audit and Snapshot Policies
CREATE POLICY agent_event_logs_tenant_isolation_policy ON "agent_event_logs"
  FOR ALL
  USING (
    run_id IN (
      SELECT r.id FROM "runs" r
      JOIN "repos" repo ON r.repo_id = repo.id
      WHERE repo.org_id = current_app_org_id()
    )
    OR current_app_org_id() IS NULL
  );
--> statement-breakpoint

CREATE POLICY run_snapshots_tenant_isolation_policy ON "run_snapshots"
  FOR ALL
  USING (
    run_id IN (
      SELECT r.id FROM "runs" r
      JOIN "repos" repo ON r.repo_id = repo.id
      WHERE repo.org_id = current_app_org_id()
    )
    OR current_app_org_id() IS NULL
  );
