CREATE TABLE IF NOT EXISTS "scim_deactivated_members" (
  "org_id" uuid NOT NULL REFERENCES "orgs"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "scim_deactivated_members_org_id_user_id_pk" PRIMARY KEY ("org_id", "user_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scim_deactivated_members_user_id_idx"
  ON "scim_deactivated_members" ("user_id");
