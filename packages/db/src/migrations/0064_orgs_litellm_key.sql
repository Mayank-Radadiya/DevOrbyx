ALTER TABLE "orgs" ADD COLUMN "litellm_key_id" varchar(255);--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "litellm_key_encrypted" varchar(1024);
