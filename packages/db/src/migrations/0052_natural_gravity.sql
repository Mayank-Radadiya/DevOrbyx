DROP INDEX "model_configs_repo_id_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "model_configs_repo_provider_uniq" ON "model_configs" USING btree ("repo_id","provider");