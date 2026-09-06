CREATE TABLE "slack_installations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"team_id" varchar(64) NOT NULL,
	"team_name" varchar(255) NOT NULL,
	"bot_user_id" varchar(64) NOT NULL,
	"bot_token_encrypted" text NOT NULL,
	"default_channel_id" varchar(64),
	"default_channel_name" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "slack_installations_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX "slack_installations_org_id_unique" ON "slack_installations" USING btree ("org_id");
