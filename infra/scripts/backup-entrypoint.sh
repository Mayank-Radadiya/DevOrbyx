#!/usr/bin/env sh
set -eu

BACKUP_CRON="${BACKUP_CRON:-0 2 * * *}"
BACKUP_DIR="${BACKUP_DIR:-/backups/postgres}"
mkdir -p "$BACKUP_DIR"

echo "=== DevOrbit Database Backup Daemon ==="
echo "Target: ${DB_USER}@${DB_HOST}:${DB_PORT}/${DB_NAME}"
echo "Schedule: ${BACKUP_CRON}"
echo "Directory: ${BACKUP_DIR}"

# 1. Run an initial backup on startup
echo "⏳ Running initial backup on startup..."
/usr/local/bin/backup-db.sh --backup || echo "⚠️ Initial backup warning; continuing on schedule."

# 2. Configure crontab for scheduled execution
mkdir -p /etc/crontabs
echo "${BACKUP_CRON} /usr/local/bin/backup-db.sh --backup >> /var/log/backup.log 2>&1" > /etc/crontabs/root
touch /var/log/backup.log

echo "✅ Backup daemon configured. Starting crond..."
exec crond -f -l 2
