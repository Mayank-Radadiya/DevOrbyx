"""Semantic vector search over the pgvector embeddings table.

Retrieval side of Project Brain: embed a natural language query via the
LiteLLM proxy, then run a cosine-distance nearest-neighbor search scoped
strictly to a single repository.
"""

import json
import logging
import uuid as uuid_pkg
from typing import Any

import asyncpg

from app.core.database import get_db_pool
from app.ingestion.embedder import (
    VALID_CHUNK_TYPES,
    call_litellm_embeddings,
    normalize_uuid,
)

logger = logging.getLogger("devorbyx.retrieval.search")

DEFAULT_SEARCH_LIMIT: int = 10


async def embed_query(
    query: str,
    model: str = "text-embedding-3-small",
    org_id: str | None = None,
) -> list[float]:
    """Embed a search query into a 1536-dimensional vector via the LiteLLM proxy.

    Raw query text is passed intentionally: secret/PII redaction happens centrally
    in the LiteLLM proxy pre-hook before requests reach the upstream provider.

    Raises:
        EmbeddingProxyError: Proxy unreachable or returned an unrecoverable error.
        EmbeddingProxyRateLimitError: Rate limit exhausted after retries.
    """
    embeddings = await call_litellm_embeddings(texts=[query], model=model, org_id=org_id)
    return embeddings[0]


async def search_repository(
    repo_id: str | uuid_pkg.UUID,
    query_vector: list[float],
    limit: int = DEFAULT_SEARCH_LIMIT,
    chunk_type: str | None = None,
    min_similarity: float | None = None,
    pool: asyncpg.Pool | None = None,
) -> list[dict[str, Any]]:
    """Run a nearest-neighbor vector search restricted to a single repository.

    Results are ordered by ascending cosine distance (descending similarity) and
    strictly filtered by ``repo_id`` for tenant isolation. Optionally filtered by
    ``chunk_type`` and a minimum cosine similarity floor.

    Returns:
        List of result dicts with keys: id, chunk_type, file_path, chunk_text,
        metadata, similarity. Empty list when the repository has no embeddings.
    """
    if limit <= 0:
        return []

    repo_uuid = normalize_uuid(repo_id)
    vector_str = f"[{','.join(f'{x:.8f}' for x in query_vector)}]"

    # $1 = repo_id (tenant isolation), $2 = query vector
    clauses = ["repo_id = $1"]
    args: list[Any] = [repo_uuid, vector_str]

    if chunk_type is not None:
        if chunk_type not in VALID_CHUNK_TYPES:
            raise ValueError(
                f"Invalid chunk_type '{chunk_type}'. Must be one of: {sorted(VALID_CHUNK_TYPES)}"
            )
        args.append(chunk_type)
        clauses.append(f"chunk_type = ${len(args)}::chunk_type")

    similarity_expr = "1 - (embedding <=> $2::vector)"
    if min_similarity is not None:
        args.append(min_similarity)
        clauses.append(f"{similarity_expr} >= ${len(args)}::float8")

    args.append(limit)
    query_sql = f"""
        SELECT id::text,
               chunk_type::text,
               file_path,
               chunk_text,
               metadata,
               {similarity_expr} AS similarity
        FROM embeddings
        WHERE {" AND ".join(clauses)}
        ORDER BY embedding <=> $2::vector
        LIMIT ${len(args)}
    """

    db_pool = pool or await get_db_pool()
    async with db_pool.acquire() as connection:
        rows = await connection.fetch(query_sql, *args)

    results: list[dict[str, Any]] = []
    for row in rows:
        metadata = row["metadata"]
        if isinstance(metadata, str):
            try:
                metadata = json.loads(metadata)
            except json.JSONDecodeError:
                logger.warning("Corrupt metadata JSON on embedding %s", row["id"])
                metadata = None
        results.append(
            {
                "id": row["id"],
                "chunk_type": row["chunk_type"],
                "file_path": row["file_path"],
                "chunk_text": row["chunk_text"],
                "metadata": metadata,
                "similarity": float(row["similarity"]),
            }
        )

    logger.debug("Vector search for repo %s returned %d result(s)", repo_uuid, len(results))
    return results
