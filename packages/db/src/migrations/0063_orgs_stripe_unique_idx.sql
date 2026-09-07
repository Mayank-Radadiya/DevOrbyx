ALTER TABLE "repos" ADD COLUMN IF NOT EXISTS "ingestion_error" text;--> statement-breakpoint
CREATE UNIQUE INDEX "orgs_stripe_customer_id_unique" ON "orgs" USING btree ("stripe_customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "orgs_stripe_subscription_id_unique" ON "orgs" USING btree ("stripe_subscription_id");