ALTER TABLE "orgs" ADD COLUMN "plan" varchar(64) DEFAULT 'free';--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "stripe_customer_id" varchar(255);--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "stripe_subscription_id" varchar(255);
