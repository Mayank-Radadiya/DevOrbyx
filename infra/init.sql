-- First-run schema initialization (runs once on empty Postgres volume).
-- Scaffold only: prove the extension loads. Real tables come from Drizzle
-- migrations in apps/web (drizzle-kit push / src/db).

CREATE EXTENSION IF NOT EXISTS vector;
GRANT ALL ON DATABASE devorbyx TO devorbyx;