-- PostgreSQL does not support removing enum values.
-- 'approval_requested' remains in notification_type after rollback.
SELECT 1;
