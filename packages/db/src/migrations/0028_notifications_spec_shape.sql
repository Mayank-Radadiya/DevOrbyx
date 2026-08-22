-- Task 77: Align notifications table with the global notification spec.
-- Enum values become severity-based; body/link rename to message/action_url;
-- message becomes nullable; org_id becomes nullable (optional in internal API).

ALTER TABLE "notifications" ALTER COLUMN "org_id" DROP NOT NULL;--> statement-breakpoint

ALTER TABLE "notifications" ALTER COLUMN "title" SET DATA TYPE varchar(255);--> statement-breakpoint

ALTER TABLE "notifications" ALTER COLUMN "body" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" RENAME COLUMN "body" TO "message";--> statement-breakpoint

ALTER TABLE "notifications" ALTER COLUMN "link" SET DATA TYPE varchar(2048) USING "link"::varchar(2048);--> statement-breakpoint
ALTER TABLE "notifications" RENAME COLUMN "link" TO "action_url";--> statement-breakpoint

-- Postgres cannot drop enum values in place; recreate the type and map legacy rows:
--   run_completed -> success | run_failed -> error | budget_exceeded -> warning | rest -> info
CREATE TYPE "notification_type_new" AS ENUM ('success', 'info', 'warning', 'error');--> statement-breakpoint

ALTER TABLE "notifications" ALTER COLUMN "type" SET DATA TYPE "notification_type_new" USING (
  CASE "type"::text
    WHEN 'run_completed' THEN 'success'::"notification_type_new"
    WHEN 'run_failed' THEN 'error'::"notification_type_new"
    WHEN 'budget_exceeded' THEN 'warning'::"notification_type_new"
    ELSE 'info'::"notification_type_new"
  END
);--> statement-breakpoint

DROP TYPE "notification_type";--> statement-breakpoint
ALTER TYPE "notification_type_new" RENAME TO "notification_type";
