ALTER TABLE "budget_caps" ADD COLUMN "issue_id" uuid;--> statement-breakpoint
ALTER TABLE "budget_caps" ADD CONSTRAINT "budget_caps_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "budget_caps_per_issue_unique_idx" ON "budget_caps" USING btree ("org_id","issue_id") WHERE cap_type = 'per_issue';
