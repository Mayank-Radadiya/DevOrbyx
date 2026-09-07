-- Rollback for 0077_run_status_conflict_handoff
-- Note: PostgreSQL does not support removing values from an ENUM type via DROP VALUE.
-- To completely revert, a full type recreation is required, or keep values dormant.
SELECT 1;
