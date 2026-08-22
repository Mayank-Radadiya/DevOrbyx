"""Project Brain system-prompt assembly: guardrails + RAG context + token budgeting.

Builds the "Project Brain" system prompt for PR reviews and issue triage by
combining three sources, in order of assembly:

1. Base identity (who the model is and how it must behave).
2. ``<RepositoryContext>`` — top-K RAG chunks from the repo's embeddings table.
3. Guardrails near the end of the prompt (anti "lost in the middle") grouped by
   severity into <StrictRules> / <Guidelines> / <InfoNotes>.

Token budgeting guarantees guardrails are never truncated; only the least
relevant RAG chunks are dropped when the prompt exceeds the configured budget.
"""

import logging
import uuid as uuid_pkg
from typing import Any

import asyncpg
import tiktoken

from app.core.config import settings
from app.core.database import get_db_pool
from app.retrieval.search import embed_query, search_repository

logger = logging.getLogger("devorbyx.ai.context_assembler")

# Hard cap so an org with thousands of rules can never blow the budget on its own.
GUARDRAIL_HARD_CAP: int = 50

# Lower sorts first: strict rules are prioritized everywhere (ordering + cap).
_SEVERITY_PRIORITY: dict[str, int] = {"strict": 0, "warning": 1, "info": 2}

# Severity -> XML tag used in the assembled prompt.
_SEVERITY_TAG: dict[str, str] = {
    "strict": "StrictRules",
    "warning": "Guidelines",
    "info": "InfoNotes",
}

_BASE_IDENTITY = (
    "You are the DevOrbit Project Brain, an expert AI staff engineer with deep "
    "knowledge of this repository. You analyze pull requests and issues using the "
    "provided repository context and the organization's guardrails. Your analysis "
    "must be precise, actionable, and grounded in the supplied code context."
)

_GUARDRAIL_PREAMBLE = (
    "The following organizational guardrails govern every response. Rules inside "
    "<StrictRules> are mandatory: if a change violates any of them, you must block "
    "PR approval and clearly cite the violated rule."
)


async def fetch_active_guardrails(
    org_id: str | uuid_pkg.UUID,
    repo_id: str | uuid_pkg.UUID,
    pool: asyncpg.Pool | None = None,
) -> list[dict[str, Any]]:
    """Fetch active guardrails applicable to a repository.

    Returns global organization-wide rules (``repo_id IS NULL``) plus rules scoped
    to ``repo_id``, excluding inactive ones, ordered strict -> warning -> info.
    """
    query_sql = """
        SELECT id::text, name, description, severity::text
        FROM guardrails
        WHERE org_id = $1
          AND is_active = true
          AND (repo_id IS NULL OR repo_id = $2)
        ORDER BY CASE severity
            WHEN 'strict' THEN 0
            WHEN 'warning' THEN 1
            ELSE 2
        END, created_at
    """

    db_pool = pool or await get_db_pool()
    async with db_pool.acquire() as connection:
        rows = await connection.fetch(
            query_sql, uuid_pkg.UUID(str(org_id)), uuid_pkg.UUID(str(repo_id))
        )

    results = [
        {
            "id": row["id"],
            "name": row["name"],
            "description": row["description"],
            "severity": row["severity"],
        }
        for row in rows
    ]
    return sorted(results, key=lambda r: _SEVERITY_PRIORITY.get(r["severity"], 3))


async def retrieve_relevant_context(
    repo_id: str | uuid_pkg.UUID,
    query: str,
    limit: int | None = None,
    pool: asyncpg.Pool | None = None,
) -> list[dict[str, Any]]:
    """Retrieve top-K relevant chunks for a query via semantic vector search.

    Tenant isolation is inherited from ``search_repository``, which strictly
    filters by ``repo_id``.
    """
    query_vector = await embed_query(query)
    return await search_repository(
        repo_id=repo_id,
        query_vector=query_vector,
        limit=limit or settings.AI_CONTEXT_RAG_LIMIT,
        pool=pool,
    )


def _get_encoding(model: str):
    """Resolve a tiktoken encoding for ``model`` without failing offline."""
    try:
        return tiktoken.encoding_for_model(model)
    except KeyError:
        logger.debug("No tiktoken BPE registered for model %s; falling back", model)
    try:
        return tiktoken.get_encoding("o200k_base")
    except Exception:
        # ponytail: offline fallback estimates tokens as chars/4 (~4 chars/token
        # for English+code); swap to cached BPE files if exact counts matter.
        logger.warning("tiktoken vocab unavailable; estimating tokens as chars/4")
        return None


def _count_tokens(text: str, encoding) -> int:
    if encoding is not None:
        return len(encoding.encode(text))
    return len(text) // 4


def _cap_guardrails(guardrails: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Apply the hard cap, keeping the highest-severity rules first."""
    ordered = sorted(guardrails, key=lambda g: _SEVERITY_PRIORITY.get(g["severity"], 3))
    if len(ordered) <= GUARDRAIL_HARD_CAP:
        return ordered
    dropped = len(ordered) - GUARDRAIL_HARD_CAP
    logger.warning(
        "Organization has %d active guardrails; capping to %d (%d lowest-severity dropped)",
        len(ordered),
        GUARDRAIL_HARD_CAP,
        dropped,
    )
    return ordered[:GUARDRAIL_HARD_CAP]


def _format_guardrails(guardrails: list[dict[str, Any]]) -> str:
    """Render guardrails grouped into severity-tagged sections.

    Empty severities are omitted entirely so no empty tags confuse the model.
    Returns "" when there are no guardrails at all.
    """
    sections: list[str] = []
    for severity in ("strict", "warning", "info"):
        group = [g for g in guardrails if g["severity"] == severity]
        if not group:
            continue
        lines = "\n".join(f"- {g['name']}: {g['description']}" for g in group)
        sections.append(f"<{_SEVERITY_TAG[severity]}>\n{lines}\n</{_SEVERITY_TAG[severity]}>")
    return "\n\n".join(sections)


def _format_chunk(chunk: dict[str, Any]) -> str:
    file_path = chunk.get("file_path") or chunk.get("metadata", {}).get("filePath") or "unknown"
    sim = chunk.get("similarity", 0)
    return f'<Chunk path="{file_path}" similarity="{sim:.2f}">\n{chunk["chunk_text"]}\n</Chunk>'


def build_system_prompt(
    guardrails: list[dict[str, Any]],
    rag_chunks: list[dict[str, Any]],
    *,
    token_budget: int | None = None,
    model: str | None = None,
) -> list[dict[str, str]]:
    """Assemble the Project Brain system prompt under a token budget.

    Chunks arrive ordered most-relevant-first from vector search. When the full
    assembly exceeds ``token_budget``, the least relevant trailing chunks are
    dropped one by one; guardrails and base identity are never truncated.

    Returns a messages list ready for the LiteLLM proxy:
    ``[{"role": "system", "content": ...}]``
    """
    budget = token_budget or settings.AI_CONTEXT_TOKEN_BUDGET
    encoding = _get_encoding(model or settings.AI_CONTEXT_MODEL)

    kept_guardrails = _cap_guardrails(guardrails)
    guardrail_section = _format_guardrails(kept_guardrails)

    def _assemble(chunks: list[dict[str, Any]]) -> str:
        prompt = _BASE_IDENTITY
        if chunks:
            inner = "\n\n".join(_format_chunk(c) for c in chunks)
            prompt += f"\n\n<RepositoryContext>\n{inner}\n</RepositoryContext>"
        if guardrail_section:
            prompt += f"\n\n{_GUARDRAIL_PREAMBLE}\n\n{guardrail_section}"
        return prompt

    # Admit chunks most-relevant-first until the budget is exhausted.
    admitted: list[dict[str, Any]] = []
    if rag_chunks:
        for chunk in rag_chunks:
            candidate = _assemble(admitted + [chunk])
            if _count_tokens(candidate, encoding) > budget:
                logger.info(
                    "Token budget %d reached after %d/%d RAG chunks; truncating least relevant",
                    budget,
                    len(admitted),
                    len(rag_chunks),
                )
                break
            admitted.append(chunk)

    return [{"role": "system", "content": _assemble(admitted)}]
