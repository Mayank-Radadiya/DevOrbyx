ALTER TABLE "runs" ADD COLUMN "preview_url" text;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "preview_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "preview_created_at" timestamp with time zone;
