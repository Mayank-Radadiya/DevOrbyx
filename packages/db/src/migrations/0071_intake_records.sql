DO $$ BEGIN
 CREATE TYPE "public"."intake_source" AS ENUM('email', 'slack');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 CREATE TYPE "public"."intake_status" AS ENUM('pending', 'confirmed', 'discarded');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "intake_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"source" "intake_source" NOT NULL,
	"source_message_id" text,
	"raw_payload" jsonb NOT NULL,
	"extracted_title" text,
	"extracted_description" text,
	"suggested_repo_id" uuid,
	"referenced_files" jsonb,
	"referenced_errors" jsonb,
	"status" "intake_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "intake_records_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "intake_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "intake_records_suggested_repo_id_repos_id_fk" FOREIGN KEY ("suggested_repo_id") REFERENCES "public"."repos"("id") ON DELETE set null ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intake_records_org_id_idx" ON "intake_records" USING btree ("org_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intake_records_user_id_idx" ON "intake_records" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intake_records_status_idx" ON "intake_records" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intake_records_source_message_id_idx" ON "intake_records" USING btree ("source_message_id");
