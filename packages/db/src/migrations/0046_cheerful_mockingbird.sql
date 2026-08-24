CREATE TYPE "public"."sso_provider" AS ENUM('saml', 'oidc');--> statement-breakpoint
CREATE TYPE "public"."sso_status" AS ENUM('active', 'inactive');--> statement-breakpoint
CREATE TABLE "sso_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"tenant" varchar(255) NOT NULL,
	"product" varchar(255) DEFAULT 'devorbit' NOT NULL,
	"provider" "sso_provider" NOT NULL,
	"metadata_url" text,
	"metadata_xml" text,
	"client_id" varchar(255),
	"client_secret" text,
	"enforce_sso" boolean DEFAULT false NOT NULL,
	"status" "sso_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sso_connections_tenant_product_unique" UNIQUE("tenant","product")
);
--> statement-breakpoint
ALTER TABLE "sso_connections" ADD CONSTRAINT "sso_connections_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sso_connections_org_id_idx" ON "sso_connections" USING btree ("org_id");