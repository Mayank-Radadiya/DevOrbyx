-- Rollback for 0067_repo_ingestion_status_values
-- Note: PostgreSQL does not support removing values from an ENUM type via DROP VALUE.
-- To completely revert, a full type recreation is required, or keep values dormant.
SELECT 1;
