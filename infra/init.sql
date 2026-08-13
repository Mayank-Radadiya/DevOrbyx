-- First-run schema initialization (runs once on empty Postgres volume).
-- Scaffold only: prove the extension loads. Real tables come from the ORM's
-- migrations (apps/api/src/db) once Drizzle/Prisma is chosen.

CREATE EXTENSION IF NOT EXISTS vector;
GRANT ALL ON DATABASE devorbyx TO devorbyx;