# Database Disaster Recovery & Backup Runbook

This document defines DevOrbit's production backup strategy, Write-Ahead Logging (WAL) continuous archiving for Point-In-Time Recovery (PITR), and the disaster recovery runbook to meet strict Recovery Time Objective (RTO < 15 minutes) and Recovery Point Objective (RPO < 5 minutes) targets.

---

## 1. Backup Strategy Overview

| Tier                         | Mechanism                                            | Schedule                   | Retention         | Storage / Destination                                |
| :--------------------------- | :--------------------------------------------------- | :------------------------- | :---------------- | :--------------------------------------------------- |
| **Logical Snapshots**        | Automated `pg_dump` via `infra/scripts/backup-db.sh` | Daily at 02:00 UTC         | 30 Days (Rolling) | Encrypted S3 / Cloud Storage bucket with Object Lock |
| **Physical Continuous PITR** | PostgreSQL Write-Ahead Log (WAL) streaming           | Continuous (< 1 min flush) | 14 Days           | S3 via `pg_wal` archiving / AWS RDS automated PITR   |
| **Replica Failover**         | Hot Standby / Multi-AZ Streaming Replication         | Synchronous / Semi-sync    | Real-time         | Secondary Availability Zone / Cloud Region           |

---

## 2. Local & Self-Hosted Snapshot Automation

### Creating a Snapshot

Run the automated snapshot script:

```bash
./infra/scripts/backup-db.sh --backup
```

- Creates gzip-compressed snapshot under `backups/postgres/devorbyx_<db>_<timestamp>.sql.gz`.
- Generates a cryptographically secure SHA-256 checksum file (`.sha256`).
- Automatically prunes snapshots older than 30 days.

### Verifying and Restoring a Snapshot

```bash
# List available backups
./infra/scripts/backup-db.sh --list

# Restore backup to a verification or target database
./infra/scripts/backup-db.sh --restore backups/postgres/devorbyx_devorbyx_20260816T130133Z.sql.gz devorbyx_restored
```

---

## 3. Production Cloud Continuous Archiving & PITR

### AWS RDS / Aurora PostgreSQL

1. **Automated Backups:** Configured with a 14-day retention window and daily snapshot schedule.
2. **Point-In-Time Recovery:** Enabled automatically via continuous transaction log upload to Amazon S3.
3. **Restoring to a Specific Timestamp:**
   ```bash
   aws rds restore-db-instance-to-point-in-time \
     --source-db-instance-identifier devorbyx-prod-db \
     --target-db-instance-identifier devorbyx-prod-db-restored \
     --restore-time "2026-08-16T12:00:00Z" \
     --db-subnet-group-name devorbyx-vpc-db-subnet \
     --vpc-security-group-ids "sg-0123456789abcdef0"
   ```

### Supabase / Neon / Managed PostgreSQL

- **Supabase Enterprise:** WAL-G continuous archiving enabled with physical base backups every 24 hours.
- **Neon:** Native copy-on-write branching allows instant point-in-time restore to any second in history within the retention window.

---

## 4. Disaster Recovery Runbook (Step-by-Step)

### Scenario A: Accidental Data Deletion / Corruption (Table Level)

1. **Declare Incident:** Notify on-call team and freeze writes if active corruption is spreading.
2. **Identify Target Timestamp:** Identify the exact UTC time $T_{target}$ prior to corruption.
3. **Spin Up Temporary Restored Instance:**
   - Execute PITR restore to timestamp $T_{target}$ on a separate instance (`devorbyx-restore-temp`).
4. **Extract & Backfill Corrupted Entities:**
   - Export corrupted tables/rows using `pg_dump` or Drizzle data scripts.
   - Apply backfill into production with primary key idempotency (`ON CONFLICT DO UPDATE`).
5. **Verify Data Integrity:** Run cross-tenant consistency checks and validation queries.

### Scenario B: Primary Database Outage / Regional Failure

1. **Failover to Hot Standby:**
   - In Multi-AZ setups, failover completes automatically in < 60 seconds.
   - If manual failover is required:
     ```sql
     -- Promote standby replica
     SELECT pg_promote();
     ```
2. **Repoint PgBouncer / Connection Pooler:**
   - Update `DB_HOST` in PgBouncer configuration or swap DNS alias (`db.internal.devorbyx.com`).
   - Reload PgBouncer without dropping client connections:
     ```sql
     PAUSE devorbyx;
     RELOAD;
     RESUME devorbyx;
     ```
3. **Verify Health:** Run health check probes on web and api services (`/api/health`).

---

## 5. Connection Pooling Production Blueprint (Check 12)

In production environments, direct connections to PostgreSQL must be strictly proxied through a connection pooler operating in **transaction pooling mode**:

- **AWS Environments:** Use **AWS RDS Proxy** attached to target DB clusters.
- **Kubernetes / Self-Hosted:** Use **PgBouncer** containerized sidecars or dedicated PgBouncer instances.
- **Supabase / Cloud Managed:** Use **Supavisor** on port `6543`.

### Critical Driver Settings:

- **`postgres.js` (TypeScript/Node/Bun):** Pass `{ prepare: false }` to prevent unnamed prepared statement conflicts in transaction mode.
- **`asyncpg` (Python / FastAPI / LiteLLM):** Pass `statement_cache_size=0` on `asyncpg.create_pool()`.
- **Session-level Commands:** Session variables (`SET search_path`, `LISTEN/NOTIFY`) must not be used in transaction pooling mode. Multi-tenancy uses explicit parameter scoping.
