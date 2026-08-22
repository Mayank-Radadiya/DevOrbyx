CREATE TABLE "feature_flags" (
	"key" varchar(64) PRIMARY KEY NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"description" varchar(255)
);
--> statement-breakpoint
CREATE TABLE "org_feature_overrides" (
	"org_id" uuid NOT NULL,
	"feature_key" varchar(64) NOT NULL,
	"is_enabled" boolean NOT NULL,
	CONSTRAINT "org_feature_overrides_org_id_feature_key_pk" PRIMARY KEY("org_id","feature_key")
);
--> statement-breakpoint
ALTER TABLE "org_feature_overrides" ADD CONSTRAINT "org_feature_overrides_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_feature_overrides" ADD CONSTRAINT "org_feature_overrides_feature_key_feature_flags_key_fk" FOREIGN KEY ("feature_key") REFERENCES "public"."feature_flags"("key") ON DELETE cascade ON UPDATE no action;