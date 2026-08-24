DROP INDEX IF EXISTS "users_deleted_at_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "orgs_deleted_at_idx";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN IF EXISTS "deleted_at";--> statement-breakpoint
ALTER TABLE "orgs" DROP COLUMN IF EXISTS "deleted_at";
