CREATE TYPE "public"."audit_destination_provider" AS ENUM('datadog', 'splunk', 'custom_webhook');--> statement-breakpoint
CREATE TABLE "audit_destinations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"provider" "audit_destination_provider" NOT NULL,
	"endpoint_url" varchar(2048) NOT NULL,
	"auth_token" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_destinations" ADD CONSTRAINT "audit_destinations_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_destinations_org_id_idx" ON "audit_destinations" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "audit_destinations_is_active_idx" ON "audit_destinations" USING btree ("is_active");