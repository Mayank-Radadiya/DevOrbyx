-- NOTE: This migration takes a non-concurrent CREATE INDEX, which briefly locks
-- writes to guardrail_logs at deploy time. For large tables, pre-create the
-- index manually before running migrations:
--   CREATE INDEX CONCURRENTLY guardrail_logs_repo_id_created_at_idx ON guardrail_logs (repo_id, created_at);
-- The applied-migration tracking then makes re-running this migration a no-op.
CREATE INDEX "guardrail_logs_repo_id_created_at_idx" ON "guardrail_logs" USING btree ("repo_id","created_at");