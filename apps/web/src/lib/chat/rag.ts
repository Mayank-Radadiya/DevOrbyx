import { getInternalApiSecret } from "../internal-auth";
import type { SearchResultChunk } from "./prompt";

export interface FetchRagContextOptions {
  limit?: number;
  timeoutMs?: number;
}

/**
 * Queries the internal FastAPI semantic search endpoint for relevant codebase chunks.
 *
 * Security & Reliability:
 * - Passes X-Internal-Secret for secure internal microservice auth.
 * - Uses AbortController with configurable timeout (default 5s) to prevent hanging connections.
 * - Fails safely by catching all network/timeout/HTTP errors and returning [] so the chat stream never crashes.
 *
 * @param repoId - Target repository UUID (strictly tenant-isolated)
 * @param query - Natural language search query extracted from the user's latest message
 * @param options - Configurable limit and timeoutMs
 */
export async function fetchRagContext(
  repoId: string,
  query: string,
  options: FetchRagContextOptions = {}
): Promise<SearchResultChunk[]> {
  if (!query || !query.trim()) {
    return [];
  }

  const internalSecret = getInternalApiSecret();
  if (!internalSecret) return [];

  const limit = options.limit || 10;
  const timeoutMs = options.timeoutMs || 5000;

  const agentBaseUrl =
    process.env.AGENT_SERVICE_URL ||
    process.env.FASTAPI_INTERNAL_URL ||
    (process.env.PORT_AGENT
      ? `http://localhost:${process.env.PORT_AGENT}`
      : "http://localhost:8000");

  const searchEndpoint = `${agentBaseUrl.replace(/\/+$/, "")}/api/internal/repos/${repoId}/search`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const response = await fetch(searchEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Secret": internalSecret,
      },
      body: JSON.stringify({
        query: query.trim(),
        limit,
      }),
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!response.ok) {
      console.warn(
        `[Project Brain Chat] FastAPI RAG search responded with status ${response.status} for repo ${repoId}`
      );
      return [];
    }

    const data = (await response.json()) as { results?: SearchResultChunk[] };
    if (data && Array.isArray(data.results)) {
      return data.results;
    }
    return [];
  } catch (error: unknown) {
    const err = error as Error;
    console.warn(
      `[Project Brain Chat] RAG context retrieval failed for repo ${repoId}: ${err.message}`
    );
    return [];
  }
}
