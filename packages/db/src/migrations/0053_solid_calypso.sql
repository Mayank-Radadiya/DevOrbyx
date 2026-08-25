CREATE TYPE "public"."dependency_vulnerability_severity" AS ENUM('low', 'medium', 'high', 'critical', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."dependency_vulnerability_status" AS ENUM('open', 'resolved', 'ignored');--> statement-breakpoint
CREATE TABLE "dependency_vulnerabilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"package_name" varchar(255) NOT NULL,
	"version" varchar(255) NOT NULL,
	"ecosystem" varchar(64) NOT NULL,
	"vulnerability_id" varchar(255) NOT NULL,
	"severity" "dependency_vulnerability_severity" DEFAULT 'unknown' NOT NULL,
	"fixed_in" varchar(255),
	"status" "dependency_vulnerability_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dependency_vulnerabilities" ADD CONSTRAINT "dependency_vulnerabilities_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dependency_vulnerabilities_repo_package_vuln_idx" ON "dependency_vulnerabilities" USING btree ("repo_id","package_name","vulnerability_id");--> statement-breakpoint
CREATE INDEX "dependency_vulnerabilities_repo_id_idx" ON "dependency_vulnerabilities" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "dependency_vulnerabilities_repo_id_status_idx" ON "dependency_vulnerabilities" USING btree ("repo_id","status");