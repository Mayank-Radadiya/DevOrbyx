import { embed } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { cosineDistance, eq, and, sql, asc } from "drizzle-orm";
import { db, repoDocuments } from "@/db";
import { isValidUuid } from "@/lib/rbac";
import { getByokKey } from "@/lib/byok-client";

export interface RelevantCodeChunk {
  id: string;
  filePath: string | null;
  codeChunk: string;
  similarity: number | null;
  chunkType: string;
  metadata?: Record<string, unknown> | null;
}

export interface FindRelevantCodeOptions {
  limit?: number;
  minSimilarity?: number;
}

/**
 * Wraps fetch so the tenant BYOK key travels in the request BODY as `api_key`
 * (LiteLLM clientside credentials) while the Bearer header stays the platform
 * key. The proxy is configured with configurable_clientside_auth_params.
 */
function withByokFetch(tenantKey?: string) {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!tenantKey || !init?.body || typeof init.body !== "string") {
      return fetch(input, init);
    }
    const body = JSON.parse(init.body);
    return fetch(input, {
      ...init,
      body: JSON.stringify({ ...body, api_key: tenantKey }),
    });
  };
}

/**
 * Creates a configured OpenAI-compatible client for embedding generation via LiteLLM proxy or direct provider.
 * Uses the org's BYOK OpenAI key when configured (Task 114).
 */
async function getEmbeddingsClient(orgId?: string) {
  const litellmProxyUrl = process.env.LITELLM_PROXY_URL || "http://localhost:4000";
  const baseURL = litellmProxyUrl.endsWith("/v1")
    ? litellmProxyUrl
    : `${litellmProxyUrl.replace(/\/+$/, "")}/v1`;

  const apiKey =
    process.env.LITELLM_MASTER_KEY || process.env.OPENAI_API_KEY || "devorbyx_litellm_proxy_key";

  let byokKey: string | undefined;
  if (orgId) {
    const byok = await getByokKey(orgId, "openai");
    if (byok) byokKey = byok;
  }

  return createOpenAI({
    baseURL,
    apiKey,
    fetch: withByokFetch(byokKey) as typeof fetch,
  });
}

/**
 * Generates a 1536-dimensional search vector for the given query text.
 */
export async function generateQueryEmbedding(query: string, orgId?: string): Promise<number[]> {
  const openai = await getEmbeddingsClient(orgId);
  const modelName = process.env.AI_EMBEDDING_MODEL || "text-embedding-3-small";

  const { embedding } = await embed({
    model: openai.embedding(modelName),
    value: query.trim(),
  });

  return embedding;
}

/**
 * Task 112: Similarity Search Utility for "Project Brain" RAG.
 *
 * Finds the top relevant codebase and documentation chunks for a user query.
 *
 * TENANT ISOLATION (Critical):
 * - Guarantees strict repository isolation by enforcing `WHERE repo_id = repoId`.
 * - Prevents cross-organization or cross-repository data leakage.
 *
 * @param query - User's search query / question
 * @param repoId - Target repository UUID (strictly tenant-isolated)
 * @param limit - Maximum number of relevant code chunks to return (default 5)
 * @returns Array of RelevantCodeChunk with file paths, code snippets, and similarity scores
 */
export async function findRelevantCode(
  query: string,
  repoId: string,
  limit = 5,
  orgId?: string
): Promise<RelevantCodeChunk[]> {
  const cleanQuery = query?.trim();
  if (!cleanQuery) {
    return [];
  }

  if (!repoId || !isValidUuid(repoId)) {
    return [];
  }

  const safeLimit = Math.max(1, Math.min(limit || 5, 50));

  try {
    const queryVector = await generateQueryEmbedding(cleanQuery, orgId);

    // Compute cosine similarity: 1 - cosine_distance
    const similarityExpr = sql<number>`round((1 - (${cosineDistance(repoDocuments.embedding, queryVector)}))::numeric, 4)::float`;

    const rows = await db
      .select({
        id: repoDocuments.id,
        filePath: repoDocuments.filePath,
        chunkText: repoDocuments.chunkText,
        chunkType: repoDocuments.chunkType,
        metadata: repoDocuments.metadata,
        similarity: similarityExpr,
      })
      .from(repoDocuments)
      .where(and(eq(repoDocuments.repoId, repoId)))
      .orderBy(asc(cosineDistance(repoDocuments.embedding, queryVector)))
      .limit(safeLimit);

    return rows.map((row) => ({
      id: row.id,
      filePath: row.filePath,
      codeChunk: row.chunkText,
      similarity: typeof row.similarity === "number" ? row.similarity : null,
      chunkType: row.chunkType,
      metadata: row.metadata as Record<string, unknown> | null,
    }));
  } catch (error: unknown) {
    const err = error as Error;
    console.warn(`[Project Brain RAG] Vector search failed for repo ${repoId}: ${err.message}`);
    return [];
  }
}
