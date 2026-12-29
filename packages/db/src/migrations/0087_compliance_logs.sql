CREATE TABLE IF NOT EXISTS "compliance_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "action" varchar(64) NOT NULL,
  "status" varchar(64) DEFAULT 'completed' NOT NULL,
  "timestamp" timestamp with time zone DEFAULT now() NOT NULL,
  "metadata" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "compliance_logs_action_idx"
  ON "compliance_logs" USING btree ("action");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "compliance_logs_timestamp_idx"
  ON "compliance_logs" USING btree ("timestamp");
