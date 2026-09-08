ALTER TABLE "repos" ADD COLUMN "is_sponsored" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "sponsor_org_id" uuid;--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "repos" ADD CONSTRAINT "repos_sponsor_org_id_orgs_id_fk" FOREIGN KEY ("sponsor_org_id") REFERENCES "public"."orgs"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "repos_sponsored_idx" ON "repos" USING btree ("is_sponsored");
