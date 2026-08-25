import asyncio
import json
import logging
import random
import uuid as uuid_pkg
from collections.abc import Callable
from typing import Any

import asyncpg
import httpx

from app.core.config import settings
from app.core.database import get_db_pool
from app.core.litellm import byok_request_fields
from app.schemas.chunk import CodeChunk

logger = logging.getLogger("devorbyx.ingestion.embedder")

# -----------------------------------------------------------------------------
# Configuration Constants
# -----------------------------------------------------------------------------

DEFAULT_EMBEDDING_MODEL: str = "text-embedding-3-small"
EXPECTED_EMBEDDING_DIMENSION: int = 1536
DEFAULT_BATCH_SIZE: int = 50
DEFAULT_MAX_RETRIES: int = 5
DEFAULT_INITIAL_BACKOFF: float = 1.0
DEFAULT_BACKOFF_FACTOR: float = 2.0
DEFAULT_MAX_BACKOFF: float = 30.0
VALID_CHUNK_TYPES: set[str] = {"code", "issue", "pr", "commit", "doc"}

INSERT_EMBEDDING_SQL: str = """
    INSERT INTO embeddings (
        id,
        repo_id,
        chunk_type,
        file_path,
        chunk_text,
        embedding,
        metadata,
        repo_commit_sha,
        created_at
    ) VALUES (
        $1,
        $2,
        $3::chunk_type,
        $4,
        $5,
        $6::vector,
        $7::jsonb,
        $8,
        NOW()
    )
"""


# -----------------------------------------------------------------------------
# Custom Exceptions
# -----------------------------------------------------------------------------


class EmbeddingError(Exception):
    """Base exception for embedding generation and storage errors."""


class EmbeddingDimensionMismatchError(EmbeddingError):
    """Raised when generated embedding vector does not match the expected 1536 dimensions."""


class EmbeddingProxyError(EmbeddingError):
    """Raised when LiteLLM proxy returns an unrecoverable error or exhausts retries."""


class EmbeddingProxyRateLimitError(EmbeddingProxyError):
    """Raised when LiteLLM proxy rate limit (HTTP 429) is exhausted after max retries."""


# -----------------------------------------------------------------------------
# Helper Utilities
# -----------------------------------------------------------------------------


def normalize_uuid(val: str | uuid_pkg.UUID) -> uuid_pkg.UUID:
    """Safely convert a string or UUID object to a valid UUID."""
    if isinstance(val, uuid_pkg.UUID):
        return val
    try:
        return uuid_pkg.UUID(str(val))
    except (ValueError, AttributeError):
        return uuid_pkg.uuid5(uuid_pkg.NAMESPACE_DNS, str(val))


def sanitize_chunks(chunks: list[dict[str, Any] | CodeChunk]) -> list[dict[str, Any]]:
    """Clean and standardize chunks, filtering out empty or whitespace-only chunks.

    The LiteLLM/OpenAI embedding endpoint rejects empty strings, so they must be
    stripped beforehand.
    """
    valid_chunks: list[dict[str, Any]] = []

    for raw_chunk in chunks:
        if isinstance(raw_chunk, CodeChunk):
            chunk_dict = raw_chunk.model_dump()
        elif isinstance(raw_chunk, dict):
            chunk_dict = dict(raw_chunk)
        else:
            continue

        chunk_text = chunk_dict.get("chunk_text") or chunk_dict.get("text")
        if chunk_text is None or not str(chunk_text).strip():
            logger.debug(
                "Skipping empty or whitespace chunk in file '%s'",
                chunk_dict.get("file_path"),
            )
            continue

        chunk_dict["chunk_text"] = str(chunk_text)

        # Normalize chunk_type to valid PostgreSQL enum value
        raw_type = chunk_dict.get("chunk_type", "code")
        if raw_type not in VALID_CHUNK_TYPES:
            chunk_dict["chunk_type"] = "code"
        else:
            chunk_dict["chunk_type"] = raw_type

        valid_chunks.append(chunk_dict)

    return valid_chunks


def create_batches(items: list[Any], batch_size: int = DEFAULT_BATCH_SIZE) -> list[list[Any]]:
    """Partition a list into batches of at most `batch_size` elements."""
    if batch_size <= 0:
        batch_size = DEFAULT_BATCH_SIZE
    return [items[i : i + batch_size] for i in range(0, len(items), batch_size)]


def build_chunk_metadata(
    chunk: dict[str, Any],
    commit_sha: str,
    repo_id: str | uuid_pkg.UUID,
) -> dict[str, Any]:
    """Construct structured metadata JSON matching the EmbeddingMetadata schema."""
    file_path = chunk.get("file_path") or chunk.get("filePath")
    start_line = chunk.get("start_line") or chunk.get("startLine")
    end_line = chunk.get("end_line") or chunk.get("endLine")
    entity_name = chunk.get("entity_name") or chunk.get("entityName")
    language = chunk.get("language")
    chunk_type = chunk.get("chunk_type", "code")

    metadata: dict[str, Any] = {
        "filePath": file_path,
        "file_path": file_path,
        "startLine": start_line,
        "start_line": start_line,
        "endLine": end_line,
        "end_line": end_line,
        "entityName": entity_name,
        "entity_name": entity_name,
        "language": language,
        "commitSha": commit_sha,
        "commit_sha": commit_sha,
        "chunkType": chunk_type,
        "chunk_type": chunk_type,
        "repoId": str(repo_id),
        "repo_id": str(repo_id),
    }

    # Pass through any additional custom fields
    for k, v in chunk.items():
        if k not in (
            "chunk_text",
            "text",
            "embedding",
            "file_path",
            "filePath",
            "start_line",
            "startLine",
            "end_line",
            "endLine",
            "entity_name",
            "entityName",
            "language",
            "chunk_type",
            "chunkType",
        ):
            metadata[k] = v

    return metadata


# -----------------------------------------------------------------------------
# LiteLLM Proxy Integration
# -----------------------------------------------------------------------------


async def call_litellm_embeddings(
    texts: list[str],
    model: str = DEFAULT_EMBEDDING_MODEL,
    proxy_url: str | None = None,
    api_key: str | None = None,
    org_id: str | None = None,
    client: httpx.AsyncClient | None = None,
    max_retries: int = DEFAULT_MAX_RETRIES,
    initial_backoff: float = DEFAULT_INITIAL_BACKOFF,
    backoff_factor: float = DEFAULT_BACKOFF_FACTOR,
    max_backoff: float = DEFAULT_MAX_BACKOFF,
) -> list[list[float]]:
    """Dispatch raw text chunks to LiteLLM proxy /embeddings with exponential backoff retry.

    NOTE: Raw text is passed intentionally. Secret/PII redaction is handled centrally
    by the LiteLLM proxy pre-hook (Task 13) before requests exit the network.
    """
    if not texts:
        return []

    base_url = (proxy_url or settings.LITELLM_PROXY_URL or "http://localhost:4000").rstrip("/")
    endpoint = f"{base_url}/embeddings"

    headers: dict[str, str] = {"Content-Type": "application/json"}
    auth_token, byok_body, key_source = await byok_request_fields(org_id, model, api_key)
    logger.info("LiteLLM call key_source=%s model=%s", key_source, model)
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"

    payload = {
        "model": model,
        "input": texts,
    }
    payload.update(byok_body)

    should_close_client = False
    if client is None:
        client = httpx.AsyncClient(timeout=60.0)
        should_close_client = True

    try:
        for attempt in range(max_retries + 1):
            try:
                response = await client.post(endpoint, json=payload, headers=headers)

                # Handle 404 endpoint fallback to /v1/embeddings if necessary
                if response.status_code == 404 and not endpoint.endswith("/v1/embeddings"):
                    fallback_endpoint = f"{base_url}/v1/embeddings"
                    logger.debug(
                        "Proxy returned 404 for %s, trying %s", endpoint, fallback_endpoint
                    )
                    response = await client.post(fallback_endpoint, json=payload, headers=headers)
                    if response.status_code != 404:
                        endpoint = fallback_endpoint

                # Success
                if response.status_code == 200:
                    data = response.json()
                    raw_items = data.get("data", [])
                    if not raw_items and texts:
                        raise EmbeddingProxyError("LiteLLM returned 200 OK but empty 'data' array")

                    # Sort by index to maintain exact positional ordering with input texts
                    sorted_items = sorted(
                        raw_items,
                        key=lambda item: item.get("index", 0) if isinstance(item, dict) else 0,
                    )

                    embeddings: list[list[float]] = []
                    for idx, item in enumerate(sorted_items):
                        vec = item.get("embedding") if isinstance(item, dict) else item
                        if not isinstance(vec, list):
                            raise EmbeddingProxyError(
                                f"Invalid embedding vector format returned at index {idx}"
                            )

                        # Dimension strictness validation
                        if len(vec) != EXPECTED_EMBEDDING_DIMENSION:
                            raise EmbeddingDimensionMismatchError(
                                f"Dimension mismatch: expected {EXPECTED_EMBEDDING_DIMENSION}, "
                                f"got {len(vec)} for model '{model}' at index {idx}."
                            )
                        embeddings.append(vec)

                    return embeddings

                # 429 Too Many Requests (Rate Limit)
                if response.status_code == 429:
                    retry_after = response.headers.get("Retry-After")
                    if retry_after and retry_after.replace(".", "", 1).isdigit():
                        delay = float(retry_after)
                    else:
                        delay = min(
                            max_backoff,
                            initial_backoff * (backoff_factor**attempt),
                        )
                    # Add jitter to prevent thundering herds
                    delay += random.uniform(0.0, 0.1 * delay)

                    if attempt < max_retries:
                        logger.warning(
                            "LiteLLM rate limit (429) on attempt %d/%d. Backing off for %.2fs...",
                            attempt + 1,
                            max_retries,
                            delay,
                        )
                        await asyncio.sleep(delay)
                        continue
                    else:
                        raise EmbeddingProxyRateLimitError(
                            f"LiteLLM rate limit (429) exceeded after {max_retries} retries: "
                            f"{response.text}"
                        )

                # Transient server errors (500, 502, 503, 504)
                if response.status_code in (500, 502, 503, 504):
                    delay = min(
                        max_backoff,
                        initial_backoff * (backoff_factor**attempt),
                    )
                    delay += random.uniform(0.0, 0.1 * delay)

                    if attempt < max_retries:
                        logger.warning(
                            "LiteLLM proxy returned HTTP %d on attempt %d/%d. Retrying in %.2fs...",
                            response.status_code,
                            attempt + 1,
                            max_retries,
                            delay,
                        )
                        await asyncio.sleep(delay)
                        continue
                    else:
                        raise EmbeddingProxyError(
                            f"LiteLLM proxy error HTTP {response.status_code} "
                            f"after {max_retries} retries: {response.text}"
                        )

                # Non-retryable client errors (400, 401, 403, 422, etc.)
                raise EmbeddingProxyError(
                    f"LiteLLM returned HTTP {response.status_code}: {response.text}"
                )

            except (httpx.TransportError, httpx.TimeoutException) as exc:
                delay = min(
                    max_backoff,
                    initial_backoff * (backoff_factor**attempt),
                )
                delay += random.uniform(0.0, 0.1 * delay)

                if attempt < max_retries:
                    logger.warning(
                        "LiteLLM network error (%s) on attempt %d/%d. Retrying in %.2fs...",
                        exc,
                        attempt + 1,
                        max_retries,
                        delay,
                    )
                    await asyncio.sleep(delay)
                    continue
                else:
                    raise EmbeddingProxyError(
                        f"LiteLLM proxy connection failed after {max_retries} retries: {exc}"
                    ) from exc

        raise EmbeddingProxyError(f"LiteLLM embedding call failed after {max_retries} retries.")
    finally:
        if should_close_client:
            await client.aclose()


# -----------------------------------------------------------------------------
# Database Insertion
# -----------------------------------------------------------------------------


async def store_embeddings_in_db(
    repo_id: str | uuid_pkg.UUID,
    commit_sha: str,
    chunk_embeddings: list[tuple[dict[str, Any], list[float]]],
    pool: asyncpg.Pool | None = None,
    conn: asyncpg.Connection | None = None,
) -> int:
    """Bulk insert vector embeddings and chunk metadata into PostgreSQL within a transaction.

    Ensures atomic insertion: if any record fails, the entire batch transaction rolls back.
    """
    if not chunk_embeddings:
        return 0

    repo_uuid = normalize_uuid(repo_id)
    records: list[tuple[Any, ...]] = []

    for chunk, embedding in chunk_embeddings:
        record_id = uuid_pkg.uuid4()
        chunk_type = chunk.get("chunk_type", "code")
        if chunk_type not in VALID_CHUNK_TYPES:
            chunk_type = "code"

        file_path = chunk.get("file_path") or chunk.get("filePath")
        chunk_text = chunk["chunk_text"]

        # Format 1536-dim vector string for pgvector '[x1,x2,...]'
        vector_str = f"[{','.join(f'{x:.8f}' for x in embedding)}]"

        metadata_dict = build_chunk_metadata(chunk, commit_sha=commit_sha, repo_id=repo_uuid)
        metadata_json = json.dumps(metadata_dict)
        sha = commit_sha[:40] if commit_sha else None

        records.append(
            (
                record_id,
                repo_uuid,
                chunk_type,
                file_path,
                chunk_text,
                vector_str,
                metadata_json,
                sha,
            )
        )

    if conn is not None:
        async with conn.transaction():
            await conn.executemany(INSERT_EMBEDDING_SQL, records)
        return len(records)

    db_pool = pool or await get_db_pool()
    async with db_pool.acquire() as connection:
        async with connection.transaction():
            await connection.executemany(INSERT_EMBEDDING_SQL, records)

    return len(records)


# -----------------------------------------------------------------------------
# Main Public Interface
# -----------------------------------------------------------------------------


async def generate_and_store_embeddings(
    repo_id: str,
    commit_sha: str,
    chunks: list[dict[str, Any] | CodeChunk],
    batch_size: int = DEFAULT_BATCH_SIZE,
    model: str = DEFAULT_EMBEDDING_MODEL,
    proxy_url: str | None = None,
    pool: asyncpg.Pool | None = None,
    client: httpx.AsyncClient | None = None,
    progress_callback: Callable[[int, int, int], None] | None = None,
    org_id: str | None = None,
) -> dict[str, Any]:
    """Generate vector embeddings for code chunks and persist them into PostgreSQL.

    1. Strips out empty/whitespace-only chunks.
    2. Groups chunks into manageable batches (e.g. 10-50 chunks).
    3. Calls local LiteLLM proxy /embeddings with exponential backoff.
    4. Validates returned vectors strictly match 1536 dimensions.
    5. Performs bulk insertion into the embeddings table inside a single database transaction.

    Returns:
        Structured summary dictionary describing the indexing operation.
    """
    total_received = len(chunks)
    valid_chunks = sanitize_chunks(chunks)

    if not valid_chunks:
        logger.info(
            "No valid chunks to embed for repo %s (received: %d, valid: 0)",
            repo_id,
            total_received,
        )
        return {
            "status": "success",
            "repo_id": str(repo_id),
            "repo_commit_sha": commit_sha,
            "chunks_received": total_received,
            "chunks_embedded": 0,
            "embeddings_stored": 0,
            "batches_processed": 0,
        }

    batches = create_batches(valid_chunks, batch_size=batch_size)
    chunk_embeddings: list[tuple[dict[str, Any], list[float]]] = []

    logger.info(
        "Generating embeddings for repo %s (chunks: %d, batches: %d, model: %s)",
        repo_id,
        len(valid_chunks),
        len(batches),
        model,
    )

    for batch_idx, batch in enumerate(batches):
        texts = [c["chunk_text"] for c in batch]
        embeddings = await call_litellm_embeddings(
            texts=texts,
            model=model,
            proxy_url=proxy_url,
            client=client,
            org_id=org_id,
        )

        if len(embeddings) != len(batch):
            raise EmbeddingProxyError(
                f"Batch {batch_idx + 1}/{len(batches)} size mismatch: sent {len(batch)} chunks, "
                f"received {len(embeddings)} embeddings."
            )

        for chunk, emb in zip(batch, embeddings, strict=True):
            chunk_embeddings.append((chunk, emb))

        if progress_callback is not None:
            try:
                progress_callback(batch_idx + 1, len(batches), len(valid_chunks))
            except Exception:
                pass

    # Persist all generated embeddings in a single atomic database transaction
    inserted_count = await store_embeddings_in_db(
        repo_id=repo_id,
        commit_sha=commit_sha,
        chunk_embeddings=chunk_embeddings,
        pool=pool,
    )

    logger.info(
        "Successfully stored %d embeddings for repo %s (commit %s)",
        inserted_count,
        repo_id,
        commit_sha,
    )

    return {
        "status": "success",
        "repo_id": str(repo_id),
        "repo_commit_sha": commit_sha,
        "chunks_received": total_received,
        "chunks_embedded": len(valid_chunks),
        "embeddings_stored": inserted_count,
        "batches_processed": len(batches),
    }
