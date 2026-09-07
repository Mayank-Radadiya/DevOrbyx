import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "../index";
import { agentEventLogs, repos, runs, users } from "../schema";
import type { PlanPayload } from "@devorbyx/shared-types";

export const AUDIT_EXPORT_BATCH_SIZE = 1000;
export const MAX_AUDIT_EXPORT_DAYS = 90;
export const SYSTEM_ACTOR_EMAIL = "system@devorbit.com";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AuditLedgerRecord {
  runId: string;
  repoId: string;
  authorizerUserId: string | null;
  authorizerEmail: string;
  plan: PlanPayload | null;
  changes: string;
  cost: number;
  outcome: string;
  createdAt: Date;
}

export async function getAuditLedger(
  orgId: string,
  from: Date,
  to: Date
): Promise<AuditLedgerRecord[]> {
  if (!UUID_RE.test(orgId)) return [];

  const ledger: AuditLedgerRecord[] = [];
  let offset = 0;

  for (;;) {
    const rows = await db
      .select({
        runId: runs.id,
        repoId: runs.repoId,
        authorizerUserId: runs.approvedByUserId,
        approverEmail: users.email,
        plan: runs.plan,
        totalCost: runs.totalCost,
        status: runs.status,
        createdAt: runs.createdAt,
        changes: sql<string>`COALESCE((SELECT string_agg(${agentEventLogs.summaryText}, '; ' ORDER BY ${agentEventLogs.timestamp} ASC) FROM ${agentEventLogs} WHERE ${agentEventLogs.runId} = ${runs.id}), '')`,
      })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .leftJoin(users, eq(runs.approvedByUserId, users.id))
      .where(and(eq(repos.orgId, orgId), gte(runs.createdAt, from), lte(runs.createdAt, to)))
      .orderBy(asc(runs.createdAt))
      .limit(AUDIT_EXPORT_BATCH_SIZE)
      .offset(offset);

    for (const row of rows) {
      ledger.push({
        runId: row.runId,
        repoId: row.repoId,
        authorizerUserId: row.authorizerUserId,
        authorizerEmail: row.approverEmail ?? SYSTEM_ACTOR_EMAIL,
        plan: row.plan,
        changes: row.changes ?? "",
        cost: Number(row.totalCost ?? 0),
        outcome: row.status,
        createdAt: row.createdAt,
      });
    }

    if (rows.length < AUDIT_EXPORT_BATCH_SIZE) break;
    offset += AUDIT_EXPORT_BATCH_SIZE;
  }

  return ledger;
}
