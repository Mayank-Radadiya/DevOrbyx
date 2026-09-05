import { eq, sql } from "drizzle-orm";
import { agentEventLogs, codeEmbeddings, embeddings, readDb, repos } from "@/db";

// ponytail: row-count estimate, not pg_total_relation_size — exact byte
// accounting needs DB-specific admin functions; revisit if billing needs it.
const EMBEDDING_ROW_BYTES = 2048;
const EVENT_LOG_ROW_BYTES = 1024;

export interface OrgFootprint {
  repoCount: number;
  embeddingRows: number;
  codeEmbeddingRows: number;
  totalEmbeddingRows: number;
  eventLogRows: number;
  storageBytes: number;
  storageMB: number;
}

/**
 * Calculates an org's data footprint: indexed repo count plus approximate
 * storage from embedding and agent event log row counts.
 * Zero-data orgs return all zeros (no division, no throw).
 */
export async function getOrgFootprint(orgId: string): Promise<OrgFootprint> {
  const [repoRow] = await readDb
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(repos)
    .where(eq(repos.orgId, orgId));

  const [embeddingRow] = await readDb
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(embeddings)
    .innerJoin(repos, eq(embeddings.repoId, repos.id))
    .where(eq(repos.orgId, orgId));

  const [codeEmbeddingRow] = await readDb
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(codeEmbeddings)
    .innerJoin(repos, eq(codeEmbeddings.repoId, repos.id))
    .where(eq(repos.orgId, orgId));

  const [eventLogRow] = await readDb
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(agentEventLogs)
    .where(eq(agentEventLogs.orgId, orgId));

  const repoCount = Number(repoRow?.count ?? 0);
  const embeddingRows = Number(embeddingRow?.count ?? 0);
  const codeEmbeddingRows = Number(codeEmbeddingRow?.count ?? 0);
  const eventLogRows = Number(eventLogRow?.count ?? 0);
  const totalEmbeddingRows = embeddingRows + codeEmbeddingRows;

  const storageBytes =
    totalEmbeddingRows * EMBEDDING_ROW_BYTES + eventLogRows * EVENT_LOG_ROW_BYTES;

  return {
    repoCount,
    embeddingRows,
    codeEmbeddingRows,
    totalEmbeddingRows,
    eventLogRows,
    storageBytes,
    storageMB: Number((storageBytes / (1024 * 1024)).toFixed(2)),
  };
}
