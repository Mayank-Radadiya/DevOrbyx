DROP INDEX IF EXISTS "model_configs_repo_provider_uniq";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "model_configs_repo_id_idx" ON "model_configs" ("repo_id");
