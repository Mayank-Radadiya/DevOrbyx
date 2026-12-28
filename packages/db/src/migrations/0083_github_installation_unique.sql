CREATE UNIQUE INDEX IF NOT EXISTS "orgs_github_installation_id_unique"
ON "orgs" ("github_installation_id")
WHERE "github_installation_id" IS NOT NULL;
