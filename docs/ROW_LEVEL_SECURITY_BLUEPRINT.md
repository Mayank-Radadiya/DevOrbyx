# Enterprise Row-Level Security (RLS) Architecture Blueprint

This blueprint outlines DevOrbit's technical architecture for introducing database-enforced **Row-Level Security (RLS)** in PostgreSQL for high-compliance enterprise deployments (SOC2, HIPAA, FedRAMP).

---

## 1. Overview & Isolation Layers

DevOrbit enforces multi-tenant boundary isolation through three complementary layers:

1. **Application-Layer Scoping (Default):** All Drizzle ORM and SQL queries explicitly join and filter on `org_id` / `repo_id`.
2. **Session Variable Context:** The API gateway / middleware sets a transactional session variable `app.current_org_id` on the database connection.
3. **Database-Enforced Row-Level Security (RLS):** PostgreSQL policies block any query (SELECT, INSERT, UPDATE, DELETE) that attempts to access rows outside `app.current_org_id`, protecting against developer mistakes, ORM join omissions, or SQL injection.

---

## 2. PostgreSQL RLS Implementation Specification

### 2.1 Enabling RLS on Core Tables

```sql
ALTER TABLE orgs ENABLE ROW LEVEL SECURITY;
ALTER TABLE repos ENABLE ROW LEVEL SECURITY;
ALTER TABLE issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_event_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE run_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE budget_caps ENABLE ROW LEVEL SECURITY;
ALTER TABLE byok_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
```

### 2.2 Organization Context Helper Function

```sql
CREATE OR REPLACE FUNCTION current_app_org_id()
RETURNS uuid AS $$
BEGIN
  RETURN NULLIF(current_setting('app.current_org_id', true), '')::uuid;
END;
$$ LANGUAGE plpgsql STABLE;
```

### 2.3 Policy Definitions

#### Repositories Table Policy

```sql
CREATE POLICY repos_tenant_isolation_policy ON repos
  FOR ALL
  USING (org_id = current_app_org_id())
  WITH CHECK (org_id = current_app_org_id());
```

#### Runs Table Policy (Via Repository Scope)

```sql
CREATE POLICY runs_tenant_isolation_policy ON runs
  FOR ALL
  USING (
    repo_id IN (
      SELECT id FROM repos WHERE org_id = current_app_org_id()
    )
  );
```

#### BYOK Keys Table Policy

```sql
CREATE POLICY byok_keys_tenant_isolation_policy ON byok_keys
  FOR ALL
  USING (org_id = current_app_org_id())
  WITH CHECK (org_id = current_app_org_id());
```

#### Notifications Table Policy

```sql
CREATE POLICY notifications_tenant_isolation_policy ON notifications
  FOR ALL
  USING (org_id = current_app_org_id())
  WITH CHECK (org_id = current_app_org_id());
```

---

## 3. Session Context Propagation

When executing requests in the Next.js API or FastAPI services, wrap transactions with session scoping:

```typescript
// TypeScript / Drizzle ORM Transaction Scoping
export async function withTenantScope<T>(
  orgId: string,
  operation: (tx: typeof db) => Promise<T>
): Promise<T> {
  return await db.transaction(async (tx) => {
    // Set transactional local configuration variable (safe with PgBouncer transaction mode)
    await tx.execute(sql`SELECT set_config('app.current_org_id', ${orgId}, true)`);
    return await operation(tx);
  });
}
```

```python
# Python / asyncpg Transaction Scoping
async with pool.acquire() as conn:
    async with conn.transaction():
        await conn.execute("SELECT set_config('app.current_org_id', $1, true)", org_id)
        # Execute tenant-isolated operations
```

---

## 4. Connection Pooling Compatibility

- Setting `is_local = true` in `set_config('app.current_org_id', ..., true)` ensures the setting is scoped strictly to the current transaction.
- When the transaction ends (`COMMIT` or `ROLLBACK`), the session variable is automatically cleared, preventing cross-tenant leakage in **PgBouncer transaction pooling mode**.
- Superusers and migration runners bypass RLS (`BYPASSRLS`), while application database roles (`devorbyx_app`) are subject to strict RLS enforcement.
