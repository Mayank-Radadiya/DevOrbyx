CREATE TABLE "agent_event_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"timestamp" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"event_type" varchar(64) NOT NULL,
	"summary_text" text NOT NULL,
	"actor_id" uuid,
	"cost_delta" numeric(10, 6) DEFAULT '0.000000' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_event_logs" ADD CONSTRAINT "agent_event_logs_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_event_logs" ADD CONSTRAINT "agent_event_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_event_logs_run_id_timestamp_idx" ON "agent_event_logs" USING btree ("run_id","timestamp");