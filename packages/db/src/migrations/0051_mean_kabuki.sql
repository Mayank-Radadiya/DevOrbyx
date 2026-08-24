ALTER TABLE "agent_event_logs" ALTER COLUMN "run_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_event_logs" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_event_logs" ADD COLUMN "repo_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_event_logs" ADD CONSTRAINT "agent_event_logs_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_event_logs" ADD CONSTRAINT "agent_event_logs_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_event_logs_org_timestamp_idx" ON "agent_event_logs" USING btree ("org_id","timestamp" DESC NULLS LAST);