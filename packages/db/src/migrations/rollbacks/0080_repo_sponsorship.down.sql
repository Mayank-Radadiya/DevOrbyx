ALTER TABLE "repos" DROP CONSTRAINT IF EXISTS "repos_sponsor_org_id_orgs_id_fk";
--> statement-breakpoint
DROP INDEX IF EXISTS "repos_sponsored_idx";
--> statement-breakpoint
ALTER TABLE "repos" DROP COLUMN IF EXISTS "sponsor_org_id";
--> statement-breakpoint
ALTER TABLE "repos" DROP COLUMN IF EXISTS "is_sponsored";
