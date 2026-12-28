#!/usr/bin/env bash
set +x
set -euo pipefail

# ==============================================================================
# DevOrbit Database Backup & Restore Utility
# Automated pg_dump snapshot generation, checksumming, retention rotation, and restore.
# ==============================================================================

DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_USER="${DB_USER:-devorbyx}"
DB_NAME="${DB_NAME:-devorbyx}"
BACKUP_DIR="${BACKUP_DIR:-$(pwd)/backups/postgres}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

TIMESTAMP=$(date -u +"%Y%m%dT%H%M%SZ")
BACKUP_FILE="${BACKUP_DIR}/devorbyx_${DB_NAME}_${TIMESTAMP}.sql.gz"
CHECKSUM_FILE="${BACKUP_FILE}.sha256"

usage() {
  echo "Usage: $0 [options]"
  echo ""
  echo "Options:"
  echo "  --backup               Create a new compressed PostgreSQL backup (default)"
  echo "  --restore <file.sql.gz> Restore a specified backup file to a target database"
  echo "  --target-db <name>     Target database for restore (defaults to RESTORE_TEST_DB or devorbyx_restore_test)"
  echo "  --list                 List existing backups in ${BACKUP_DIR}"
  echo "  --help                 Show this help message"
  exit 1
}

create_backup() {
  mkdir -p "${BACKUP_DIR}"
  echo "📦 Creating compressed database backup for '${DB_NAME}' at ${DB_HOST}:${DB_PORT}..."
  
  if command -v docker &>/dev/null && docker ps --format '{{.Names}}' | grep -x 'devorbyx-postgres' > /dev/null; then
    echo "🐳 Using running container 'devorbyx-postgres' for pg_dump..."
    docker exec devorbyx-postgres pg_dump -U "${DB_USER}" -d "${DB_NAME}" --clean --if-exists --no-owner --no-privileges | gzip -9 > "${BACKUP_FILE}"
  elif command -v pg_dump &>/dev/null; then
    : "${PGPASSWORD:?required environment variable PGPASSWORD is unset or empty}"
    PGPASSWORD="$PGPASSWORD" pg_dump -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" --clean --if-exists --no-owner --no-privileges | gzip -9 > "${BACKUP_FILE}"
  else
    echo "❌ Error: Neither local pg_dump nor devorbyx-postgres container found."
    exit 1
  fi

  # Generate SHA-256 Checksum
  if command -v shasum &>/dev/null; then
    shasum -a 256 "${BACKUP_FILE}" > "${CHECKSUM_FILE}"
  elif command -v sha256sum &>/dev/null; then
    sha256sum "${BACKUP_FILE}" > "${CHECKSUM_FILE}"
  fi

  BACKUP_SIZE=$(du -h "${BACKUP_FILE}" | cut -f1)
  echo "✅ Backup successfully created: ${BACKUP_FILE} (${BACKUP_SIZE})"
  echo "🔒 Checksum generated: ${CHECKSUM_FILE}"

  # Retention Cleanup
  echo "🧹 Cleaning up backups older than ${RETENTION_DAYS} days..."
  find "${BACKUP_DIR}" -type f -name "devorbyx_*.sql.gz*" -mtime "+${RETENTION_DAYS}" -delete
  echo "✨ Backup rotation complete."
}

restore_backup() {
  local file="$1"
  local target_db="${2:-${RESTORE_TEST_DB:-devorbyx_restore_test}}"

  if [[ ! -f "$file" ]]; then
    echo "❌ Error: Backup file not found: $file"
    exit 1
  fi

  echo "🔄 Verifying checksum for $file..."
  if [[ -f "${file}.sha256" ]]; then
    if command -v shasum &>/dev/null; then
      shasum -a 256 -c "${file}.sha256"
    elif command -v sha256sum &>/dev/null; then
      sha256sum -c "${file}.sha256"
    fi
    echo "✅ Checksum verified."
  else
    echo "⚠️ Warning: No checksum file found for verification. Proceeding..."
  fi

  echo "🛠️ Provisioning target database '${target_db}'..."
  if command -v docker &>/dev/null && docker ps --format '{{.Names}}' | grep -x 'devorbyx-postgres' > /dev/null; then
    docker exec devorbyx-postgres psql -U "${DB_USER}" -d postgres -c "DROP DATABASE IF EXISTS ${target_db};"
    docker exec devorbyx-postgres psql -U "${DB_USER}" -d postgres -c "CREATE DATABASE ${target_db};"
    echo "📥 Restoring dump into '${target_db}'..."
    gunzip -c "$file" | docker exec -i devorbyx-postgres psql -U "${DB_USER}" -d "${target_db}" >/dev/null
    echo "🔍 Verifying table count in '${target_db}'..."
    TABLE_COUNT=$(docker exec devorbyx-postgres psql -U "${DB_USER}" -d "${target_db}" -t -c "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public';")
    echo "✅ Restore verified! Restored public tables: $(echo "$TABLE_COUNT" | tr -d '[:space:]')"
  else
    echo "❌ Error: devorbyx-postgres container required for test restore execution."
    exit 1
  fi
}

list_backups() {
  if [[ -d "${BACKUP_DIR}" ]]; then
    echo "📂 Available backups in ${BACKUP_DIR}:"
    ls -lh "${BACKUP_DIR}"/*.sql.gz 2>/dev/null || echo "No backups found."
  else
    echo "No backup directory exists yet."
  fi
}

# Main Command Dispatcher
case "${1:-backup}" in
  --backup|backup)
    create_backup
    ;;
  --restore|restore)
    if [[ $# -lt 2 ]]; then
      echo "❌ Error: --restore requires a backup file argument."
      usage
    fi
    restore_backup "$2" "${3:-devorbyx_restore_test}"
    ;;
  --list|list)
    list_backups
    ;;
  --help|help|-h)
    usage
    ;;
  *)
    echo "Unknown option: $1"
    usage
    ;;
esac
