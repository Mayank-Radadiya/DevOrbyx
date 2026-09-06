ALTER TABLE "runs" ADD COLUMN IF NOT EXISTS "org_id" uuid;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "runs" ADD CONSTRAINT "runs_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
UPDATE "runs" SET "org_id" = "repos"."org_id" FROM "repos" WHERE "runs"."repo_id" = "repos"."id" AND "runs"."org_id" IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "runs_org_id_idx" ON "runs" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "runs_org_id_status_idx" ON "runs" USING btree ("org_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "runs_status_idx" ON "runs" USING btree ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "repos_org_id_idx" ON "repos" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_event_logs_run_id_idx" ON "agent_event_logs" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "org_memberships_user_id_idx" ON "org_memberships" USING btree ("user_id");
