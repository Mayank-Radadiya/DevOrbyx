DROP TRIGGER IF EXISTS set_orgs_updated_at ON "orgs";
--> statement-breakpoint
DROP TRIGGER IF EXISTS set_users_updated_at ON "users";
--> statement-breakpoint
DROP TRIGGER IF EXISTS set_org_memberships_updated_at ON "org_memberships";
--> statement-breakpoint
DROP TRIGGER IF EXISTS set_repos_updated_at ON "repos";
--> statement-breakpoint
DROP TRIGGER IF EXISTS set_issues_updated_at ON "issues";
--> statement-breakpoint
DROP TRIGGER IF EXISTS set_runs_updated_at ON "runs";
--> statement-breakpoint
DROP TRIGGER IF EXISTS set_blast_radius_rules_updated_at ON "blast_radius_rules";
--> statement-breakpoint
DROP TRIGGER IF EXISTS set_budget_caps_updated_at ON "budget_caps";
--> statement-breakpoint
DROP TRIGGER IF EXISTS set_model_configs_updated_at ON "model_configs";
--> statement-breakpoint
DROP TRIGGER IF EXISTS set_byok_keys_updated_at ON "byok_keys";
--> statement-breakpoint
DROP FUNCTION IF EXISTS set_updated_at();
