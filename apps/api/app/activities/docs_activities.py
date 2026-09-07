"""Temporal activities for auto-documentation generator (Task 189).

Provides:
1. Targeted RAG retrieval activities:
   - Architecture: Core structural files, configs, entry points.
   - Modules: Directory structures, internal libraries, class definitions.
   - API Surface: Route definitions, exported functions, public interfaces.
   - Patterns: Standing rules (Task 172) and repeated code structures.
   - retrieve_all_docs_context_activity: Composite activity gathering all 4 contexts.
2. LLM synthesis activity (synthesize_docs_activity):
   - Multi-part RAG context synthesis via LiteLLM proxy into Markdown.
   - Mandatory sections: ## Architecture Overview, ## Module Descriptions,
     ## API Surface, ## Key Patterns.
   - Handles insufficient context ("No public API surface detected").
3. Persistence activity (save_docs_activity):
   - Saves final Markdown to Project Brain embeddings as a doc chunk and returns metadata.
"""

from __future__ import annotations

import asyncio
import json
import logging
import random
from datetime import UTC, datetime
from typing import Any

import asyncpg
import httpx
from temporalio import activity

from app.core.config import settings
from app.core.database import get_db_pool
from app.core.litellm import byok_request_fields
from app.ingestion.embedder import normalize_uuid
from app.retrieval.search import embed_query, search_repository
from app.services.context_assembler import fetch_active_guardrails

logger = logging.getLogger("devorbyx.activities.docs")

DEFAULT_DOCS_MODEL = "gpt-4o"
DEFAULT_MAX_RETRIES = 3
DEFAULT_INITIAL_BACKOFF = 1.0
DEFAULT_BACKOFF_FACTOR = 2.0
DEFAULT_MAX_BACKOFF = 15.0

# Targeted queries for each documentation dimension
TARGETED_QUERIES = {
    "architecture": (
        "core structural files architecture overview main entry points configuration "
        "root layout dependency configuration bootstrap setup"
    ),
    "modules": (
        "directory structures internal libraries class definitions modules services "
        "packages components utilities domain models"
    ),
    "api_surface": (
        "API surface route definitions exported functions endpoints controllers "
        "public interfaces HTTP handlers request response types"
    ),
    "patterns": (
        "standing rules coding standards repeated code patterns architectural conventions "
        "guardrails error handling style guide conventions"
    ),
}

DOCS_SYNTHESIS_SYSTEM_PROMPT = """You are DevOrbit's technical documentation generator.
Your task is to synthesize semantic code and documentation chunks retrieved from the
Project Brain into a unified, high-quality, comprehensive Markdown document.

You MUST structure the documentation using the following four exact Markdown level 2
headers in this order:
## Architecture Overview
## Module Descriptions
## API Surface
## Key Patterns

Rules for synthesis:
1. ## Architecture Overview
Synthesize high-level architecture, main entry points, configurations, and core design
of the repository based on the provided context.
If no architectural information is found in the context, output:
"No architecture overview detected."

2. ## Module Descriptions
Detail primary directories, packages, modules, classes, and internal libraries.
Describe their responsibilities and interactions.
If no module structure is found in the context, output:
"No module descriptions detected."

3. ## API Surface
Document all route definitions, endpoints, exported functions, public classes, and interfaces
discovered in the context. Include HTTP methods, path parameters, and request/response shapes.
CRITICAL CONSTRAINT: If the context contains no API routes, endpoints, or public interfaces,
or if retrieval returns low relevance, you MUST explicitly state:
"No public API surface detected."
Do NOT hallucinate or invent endpoints.

4. ## Key Patterns
Document standing rules, coding conventions, recurring architectural idioms, error handling
practices, and design patterns.
If no standing rules or patterns are evident, output:
"No key patterns detected."

Format strictly in clean GitHub-flavored Markdown. Base descriptions strictly on context."""


async def _search_code_embeddings_fallback(
    repo_id: str,
    query_vector: list[float],
    limit: int = 8,
    pool: asyncpg.Pool | None = None,
) -> list[dict[str, Any]]:
    """Fallback search against code_embeddings table if embeddings table is empty."""
    try:
        repo_uuid = normalize_uuid(repo_id)
        vector_str = f"[{','.join(f'{x:.8f}' for x in query_vector)}]"
        db_pool = pool or await get_db_pool()
        query_sql = """
            SELECT id::text,
                   'code' AS chunk_type,
                   file_path,
                   content AS chunk_text,
                   '{}'::jsonb AS metadata,
                   (1 - (embedding <=> $2::vector)) AS similarity
            FROM code_embeddings
            WHERE repo_id = $1
            ORDER BY embedding <=> $2::vector
            LIMIT $3
        """
        async with db_pool.acquire() as conn:
            rows = await conn.fetch(query_sql, repo_uuid, vector_str, limit)
        return [
            {
                "id": row["id"],
                "chunk_type": row["chunk_type"],
                "file_path": row["file_path"],
                "chunk_text": row["chunk_text"],
                "metadata": {},
                "similarity": float(row["similarity"]),
            }
            for row in rows
        ]
    except Exception as exc:
        logger.debug("code_embeddings fallback search skipped: %s", exc)
        return []


async def targeted_rag_search(
    repo_id: str,
    query: str,
    limit: int = 8,
    org_id: str | None = None,
    pool: asyncpg.Pool | None = None,
) -> list[dict[str, Any]]:
    """Executes a targeted semantic search against pgvector Project Brain."""
    clean_query = query.strip()
    if not clean_query:
        return []

    try:
        query_vector = await embed_query(clean_query, org_id=org_id)
        chunks = await search_repository(
            repo_id=repo_id,
            query_vector=query_vector,
            limit=limit,
            pool=pool,
        )
        if not chunks:
            chunks = await _search_code_embeddings_fallback(
                repo_id=repo_id,
                query_vector=query_vector,
                limit=limit,
                pool=pool,
            )
        return chunks
    except Exception as exc:
        logger.warning(
            "Targeted RAG search failed for repo=%s, query='%s': %s",
            repo_id,
            clean_query[:50],
            exc,
        )
        return []


@activity.defn(name="retrieve_architecture_context_activity")
async def retrieve_architecture_context_activity(
    repo_id: str,
    org_id: str | None = None,
    limit: int = 8,
) -> list[dict[str, Any]]:
    """Gathers structural files, configuration, and entry points for Architecture."""
    logger.info("Retrieving architecture context for repo=%s", repo_id)
    return await targeted_rag_search(
        repo_id=repo_id,
        query=TARGETED_QUERIES["architecture"],
        limit=limit,
        org_id=org_id,
    )


@activity.defn(name="retrieve_modules_context_activity")
async def retrieve_modules_context_activity(
    repo_id: str,
    org_id: str | None = None,
    limit: int = 8,
) -> list[dict[str, Any]]:
    """Gathers directory structures, class definitions, and internal libraries for Modules."""
    logger.info("Retrieving modules context for repo=%s", repo_id)
    return await targeted_rag_search(
        repo_id=repo_id,
        query=TARGETED_QUERIES["modules"],
        limit=limit,
        org_id=org_id,
    )


@activity.defn(name="retrieve_api_surface_context_activity")
async def retrieve_api_surface_context_activity(
    repo_id: str,
    org_id: str | None = None,
    limit: int = 8,
) -> list[dict[str, Any]]:
    """Gathers route definitions, exported functions, and public interfaces for API Surface."""
    logger.info("Retrieving API surface context for repo=%s", repo_id)
    return await targeted_rag_search(
        repo_id=repo_id,
        query=TARGETED_QUERIES["api_surface"],
        limit=limit,
        org_id=org_id,
    )


@activity.defn(name="retrieve_patterns_context_activity")
async def retrieve_patterns_context_activity(
    repo_id: str,
    org_id: str | None = None,
    limit: int = 8,
) -> list[dict[str, Any]]:
    """Gathers standing rules (Task 172) and repeated code structures for Patterns."""
    logger.info("Retrieving patterns context for repo=%s", repo_id)
    chunks = await targeted_rag_search(
        repo_id=repo_id,
        query=TARGETED_QUERIES["patterns"],
        limit=limit,
        org_id=org_id,
    )

    # Augment with active guardrails / standing rules from database (Task 172)
    if org_id:
        try:
            active_rules = await fetch_active_guardrails(org_id=org_id, repo_id=repo_id)
            if active_rules:
                rules_lines = [
                    f"- Rule: {r.get('name')}: {r.get('description')} "
                    f"(severity: {r.get('severity')})"
                    for r in active_rules
                ]
                chunks.insert(
                    0,
                    {
                        "id": "standing-rules",
                        "chunk_type": "doc",
                        "file_path": ".devorbit/standing-rules",
                        "chunk_text": (
                            "Project Standing Rules & Custom Guardrails (Task 172):\n"
                            + "\n".join(rules_lines)
                        ),
                        "metadata": {"source": "guardrails_table"},
                        "similarity": 1.0,
                    },
                )
        except Exception as exc:
            logger.debug("Failed to augment standing rules: %s", exc)

    return chunks


@activity.defn(name="retrieve_all_docs_context_activity")
async def retrieve_all_docs_context_activity(
    repo_id: str,
    org_id: str | None = None,
    limit_per_category: int = 8,
) -> dict[str, list[dict[str, Any]]]:
    """Composite activity retrieving all 4 targeted contexts concurrently."""
    logger.info("Gathering all docs context for repo=%s", repo_id)
    arch, modules, api, patterns = await asyncio.gather(
        retrieve_architecture_context_activity(repo_id, org_id, limit_per_category),
        retrieve_modules_context_activity(repo_id, org_id, limit_per_category),
        retrieve_api_surface_context_activity(repo_id, org_id, limit_per_category),
        retrieve_patterns_context_activity(repo_id, org_id, limit_per_category),
    )
    return {
        "architecture": arch,
        "modules": modules,
        "api_surface": api,
        "patterns": patterns,
    }


def format_chunks_for_prompt(chunks: list[dict[str, Any]], max_chars: int = 6000) -> str:
    """Formats retrieved RAG chunks into clean delimited text for LLM prompt."""
    if not chunks:
        return "No relevant context found in repository brain."

    formatted = []
    current_chars = 0
    for idx, c in enumerate(chunks, start=1):
        file_path = c.get("file_path") or "unknown"
        text = (c.get("chunk_text") or "").strip()
        header = f"--- Chunk {idx} ({file_path}) ---"
        snippet = f"{header}\n{text}\n"

        if current_chars + len(snippet) > max_chars:
            remaining = max_chars - current_chars
            if remaining > 100:
                formatted.append(f"{header}\n{text[:remaining]}... [truncated]")
            break
        formatted.append(snippet)
        current_chars += len(snippet)

    return "\n".join(formatted)


def ensure_required_headers(markdown: str) -> str:
    """Guarantees all four mandatory level-2 headers exist in the output markdown."""
    required = [
        ("## Architecture Overview", "No architecture overview detected."),
        ("## Module Descriptions", "No module descriptions detected."),
        ("## API Surface", "No public API surface detected."),
        ("## Key Patterns", "No key patterns detected."),
    ]
    result = markdown.strip()
    for header, fallback_text in required:
        if header not in result:
            result = f"{result}\n\n{header}\n{fallback_text}"
    return result


def create_fallback_docs(repo_name: str = "Repository") -> str:
    """Creates a deterministic fallback documentation markdown document."""
    return f"""# Project Documentation: {repo_name}

## Architecture Overview
No architecture overview detected.

## Module Descriptions
No module descriptions detected.

## API Surface
No public API surface detected.

## Key Patterns
No key patterns detected.
"""


@activity.defn(name="synthesize_docs_activity")
async def synthesize_docs_activity(
    repo_id: str,
    contexts: dict[str, list[dict[str, Any]]],
    org_id: str | None = None,
    repo_name: str | None = None,
    model: str = DEFAULT_DOCS_MODEL,
    client: httpx.AsyncClient | None = None,
    max_retries: int = DEFAULT_MAX_RETRIES,
    initial_backoff: float = DEFAULT_INITIAL_BACKOFF,
    backoff_factor: float = DEFAULT_BACKOFF_FACTOR,
    max_backoff: float = DEFAULT_MAX_BACKOFF,
) -> str:
    """Synthesizes RAG contexts into structured Markdown via LiteLLM proxy."""
    repo_title = repo_name or f"Repository {repo_id}"
    logger.info("Synthesizing docs for %s (model=%s)", repo_title, model)

    arch_chunks = contexts.get("architecture", [])
    module_chunks = contexts.get("modules", [])
    api_chunks = contexts.get("api_surface", [])
    pattern_chunks = contexts.get("patterns", [])

    arch_context = format_chunks_for_prompt(arch_chunks)
    module_context = format_chunks_for_prompt(module_chunks)
    api_context = format_chunks_for_prompt(api_chunks)
    pattern_context = format_chunks_for_prompt(pattern_chunks)

    api_guidance = (
        "Note: The API Surface context has relevant routes/interfaces below. Document them."
        if api_chunks
        else (
            "Note: The API Surface context contains NO routes or interfaces. "
            "Explicitly state 'No public API surface detected'."
        )
    )

    user_prompt = f"""Synthesize comprehensive technical documentation for {repo_title}.

<ArchitectureContext>
{arch_context}
</ArchitectureContext>

<ModulesContext>
{module_context}
</ModulesContext>

<ApiSurfaceContext>
{api_guidance}
{api_context}
</ApiSurfaceContext>

<PatternsContext>
{pattern_context}
</PatternsContext>

Synthesize the above context into a unified Markdown document.
Ensure all four sections are explicitly generated."""

    base_url = (settings.LITELLM_PROXY_URL or "http://localhost:4000").rstrip("/")
    endpoint = f"{base_url}/chat/completions"

    headers = {"Content-Type": "application/json"}
    auth_token, byok_body, key_source = await byok_request_fields(org_id, model)
    logger.info("LiteLLM docs synthesis key_source=%s model=%s", key_source, model)
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"

    payload: dict[str, Any] = {
        "model": model,
        "temperature": 0.2,
        "messages": [
            {"role": "system", "content": DOCS_SYNTHESIS_SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
        "metadata": {
            "org_id": org_id or "",
            "repo_id": repo_id,
            "action": "generate_docs",
        },
    }
    payload.update(byok_body)

    should_close_client = False
    if client is None:
        client = httpx.AsyncClient(timeout=120.0)
        should_close_client = True

    try:
        for attempt in range(max_retries + 1):
            try:
                response = await client.post(endpoint, json=payload, headers=headers)

                # Fallback to /v1/chat/completions on 404
                if response.status_code == 404 and not endpoint.endswith("/v1/chat/completions"):
                    fallback_endpoint = f"{base_url}/v1/chat/completions"
                    response = await client.post(fallback_endpoint, json=payload, headers=headers)
                    if response.status_code != 404:
                        endpoint = fallback_endpoint

                if response.status_code == 200:
                    data = response.json()
                    choices = data.get("choices") or []
                    if choices:
                        raw_markdown = choices[0].get("message", {}).get("content", "")
                        if raw_markdown:
                            return ensure_required_headers(raw_markdown)

                if response.status_code == 429:
                    retry_after = response.headers.get("Retry-After")
                    if retry_after and retry_after.replace(".", "", 1).isdigit():
                        delay = float(retry_after)
                    else:
                        delay = min(max_backoff, initial_backoff * (backoff_factor**attempt))
                    delay += random.uniform(0.0, 0.1 * delay)
                    if attempt < max_retries:
                        logger.warning(
                            "LiteLLM docs rate limit 429 (attempt %d/%d). Retry in %.2fs",
                            attempt + 1,
                            max_retries,
                            delay,
                        )
                        await asyncio.sleep(delay)
                        continue
                    break

                if response.status_code in (500, 502, 503, 504):
                    delay = min(max_backoff, initial_backoff * (backoff_factor**attempt))
                    delay += random.uniform(0.0, 0.1 * delay)
                    if attempt < max_retries:
                        logger.warning(
                            "LiteLLM docs HTTP %d (attempt %d/%d). Retry in %.2fs",
                            response.status_code,
                            attempt + 1,
                            max_retries,
                            delay,
                        )
                        await asyncio.sleep(delay)
                        continue
                    break

                logger.error(
                    "LiteLLM docs synthesis HTTP %d: %s",
                    response.status_code,
                    response.text[:200],
                )
                break

            except (httpx.TransportError, httpx.TimeoutException) as exc:
                delay = min(max_backoff, initial_backoff * (backoff_factor**attempt))
                delay += random.uniform(0.0, 0.1 * delay)
                if attempt < max_retries:
                    logger.warning(
                        "LiteLLM docs network error (%s) attempt %d/%d. Retry in %.2fs",
                        exc,
                        attempt + 1,
                        max_retries,
                        delay,
                    )
                    await asyncio.sleep(delay)
                    continue
                logger.error("LiteLLM docs synthesis failed after %d retries: %s", max_retries, exc)
                break

        return create_fallback_docs(repo_title)
    finally:
        if should_close_client:
            await client.aclose()


@activity.defn(name="save_docs_activity")
async def save_docs_activity(
    repo_id: str,
    markdown_content: str,
    org_id: str | None = None,
    commit_sha: str = "HEAD",
) -> dict[str, Any]:
    """Persists generated Markdown documentation to the Project Brain embeddings table."""
    logger.info("Persisting generated docs for repo=%s (%d chars)", repo_id, len(markdown_content))
    repo_uuid = normalize_uuid(repo_id)

    persisted_to_db = False
    try:
        pool = await get_db_pool()
        if pool:
            summary_snippet = markdown_content[:2000]
            vector_str = None
            try:
                doc_vector = await embed_query(summary_snippet, org_id=org_id)
                vector_str = f"[{','.join(f'{x:.8f}' for x in doc_vector)}]"
            except Exception:
                vector_str = None

            metadata_json = json.dumps(
                {
                    "source": "auto_docs_generator",
                    "generated_at": datetime.now(UTC).isoformat(),
                    "char_count": len(markdown_content),
                }
            )

            async with pool.acquire() as conn:
                if vector_str:
                    await conn.execute(
                        """
                        INSERT INTO embeddings (
                            repo_id, chunk_type, file_path, chunk_text,
                            embedding, metadata, repo_commit_sha
                        ) VALUES (
                            $1, 'doc'::chunk_type, 'PROJECT_DOCUMENTATION.md',
                            $2, $3::vector, $4::jsonb, $5
                        )
                        """,
                        repo_uuid,
                        markdown_content,
                        vector_str,
                        metadata_json,
                        commit_sha,
                    )
                else:
                    await conn.execute(
                        """
                        INSERT INTO embeddings (
                            repo_id, chunk_type, file_path, chunk_text,
                            metadata, repo_commit_sha
                        ) VALUES (
                            $1, 'doc'::chunk_type, 'PROJECT_DOCUMENTATION.md',
                            $2, $3::jsonb, $4
                        )
                        """,
                        repo_uuid,
                        markdown_content,
                        metadata_json,
                        commit_sha,
                    )
            persisted_to_db = True
    except Exception as exc:
        logger.warning("Could not persist generated docs to database embeddings: %s", exc)

    return {
        "status": "saved",
        "repo_id": str(repo_id),
        "persisted_to_db": persisted_to_db,
        "char_count": len(markdown_content),
        "saved_at": datetime.now(UTC).isoformat(),
    }


__all__ = [
    "DEFAULT_DOCS_MODEL",
    "DOCS_SYNTHESIS_SYSTEM_PROMPT",
    "TARGETED_QUERIES",
    "create_fallback_docs",
    "ensure_required_headers",
    "format_chunks_for_prompt",
    "retrieve_all_docs_context_activity",
    "retrieve_api_surface_context_activity",
    "retrieve_architecture_context_activity",
    "retrieve_modules_context_activity",
    "retrieve_patterns_context_activity",
    "save_docs_activity",
    "synthesize_docs_activity",
    "targeted_rag_search",
]
