ALTER TABLE "runs" DROP CONSTRAINT "runs_triggered_by_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "triggered_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_triggered_by_user_id_users_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "byok_keys_org_id_idx" ON "byok_keys" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "model_configs_repo_id_idx" ON "model_configs" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "notifications_org_id_idx" ON "notifications" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "org_memberships_user_id_idx" ON "org_memberships" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "repos_org_id_idx" ON "repos" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "runs_repo_id_created_at_idx" ON "runs" USING btree ("repo_id","created_at");--> statement-breakpoint
CREATE INDEX "runs_issue_id_idx" ON "runs" USING btree ("issue_id");--> statement-breakpoint
CREATE INDEX "runs_status_idx" ON "runs" USING btree ("status");