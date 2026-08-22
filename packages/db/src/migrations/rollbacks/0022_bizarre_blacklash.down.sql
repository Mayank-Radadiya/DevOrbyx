DROP POLICY IF EXISTS pr_reviews_tenant_isolation_policy ON "pr_reviews";
DROP TABLE IF EXISTS "pr_reviews" CASCADE;
ALTER TABLE "repos" DROP COLUMN IF EXISTS "ai_pr_review_enabled";
