CREATE TABLE "run_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"step_number" integer NOT NULL,
	"repo_commit_sha" varchar(40) NOT NULL,
	"full_system_prompt" text NOT NULL,
	"full_user_prompt" text NOT NULL,
	"retrieved_rag_chunks" jsonb NOT NULL,
	"model_name" varchar(64) NOT NULL,
	"model_parameters" jsonb NOT NULL,
	"raw_llm_response" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "run_snapshots" ADD CONSTRAINT "run_snapshots_event_id_agent_event_logs_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."agent_event_logs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_snapshots" ADD CONSTRAINT "run_snapshots_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "run_snapshots_run_id_step_number_idx" ON "run_snapshots" USING btree ("run_id","step_number");