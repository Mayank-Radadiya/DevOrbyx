"""Tests for the AI context assembler: guardrail fetching, RAG injection, budgeting."""

import uuid
from typing import Any

import pytest

from app.ai.context_assembler import (
    GUARDRAIL_HARD_CAP,
    build_system_prompt,
    fetch_active_guardrails,
    retrieve_relevant_context,
)

# -----------------------------------------------------------------------------
# Mock Database Infrastructure Fixtures (mirrors test_search.py conventions)
# -----------------------------------------------------------------------------


class GuardrailMockConnection:
    """In-memory asyncpg mock connection simulating the guardrails SELECT."""

    def __init__(self, rows: list[dict[str, Any]] | None = None):
        self.rows = rows or []
        self.executed_queries: list[tuple[str, list[Any]]] = []

    def transaction(self):  # pragma: no cover - fetcher never writes
        raise NotImplementedError("Guardrails mock is read-only")

    async def fetch(self, query: str, *args):
        self.executed_queries.append((query, list(args)))
        org_id, repo_id = args[0], args[1]
        matched = [
            r
            for r in self.rows
            if r["org_id"] == org_id and (r["repo_id"] is None or r["repo_id"] == repo_id)
        ]
        # Emulate ORDER BY CASE severity (strict -> warning -> info).
        priority = {"strict": 0, "warning": 1, "info": 2}
        return sorted(matched, key=lambda r: priority.get(r["severity"], 3))


class GuardrailMockPool:
    def __init__(self, connection: GuardrailMockConnection):
        self.connection = connection

    def acquire(self):
        conn = self.connection

        class MockAcquireContext:
            async def __aenter__(self):
                return conn

            async def __aexit__(self, exc_type, exc_val, exc_tb):
                pass

        return MockAcquireContext()


def make_guardrail(
    severity: str = "warning",
    repo_id: uuid.UUID | None = None,
    name: str | None = None,
) -> dict[str, Any]:
    return {
        "id": uuid.uuid4(),
        "org_id": uuid.uuid4(),
        "repo_id": repo_id,
        "name": name or f"Guardrail-{severity}",
        "description": f"Enforce {severity} requirements",
        "severity": severity,
        "is_active": True,
    }


def make_chunk(similarity: float = 0.85, text: str = "const auth = true;") -> dict[str, Any]:
    return {
        "id": uuid.uuid4(),
        "repo_id": uuid.uuid4(),
        "file_path": "src/auth/service.ts",
        "chunk_text": text,
        "similarity": similarity,
        "metadata": {"filePath": "src/auth/service.ts"},
    }


# -----------------------------------------------------------------------------
# Unit Tests: fetch_active_guardrails
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_fetch_active_guardrails_orders_strict_first():
    org_id = uuid.uuid4()
    repo_id = uuid.uuid4()

    g_info = {**make_guardrail("info"), "org_id": org_id, "repo_id": repo_id}
    g_strict = {**make_guardrail("strict"), "org_id": org_id, "repo_id": repo_id}
    g_warn = {**make_guardrail("warning"), "org_id": org_id, "repo_id": repo_id}

    # Rows arrive unordered; severity priority must reorder them.
    conn = GuardrailMockConnection(rows=[g_info, g_warn, g_strict])
    pool = GuardrailMockPool(conn)

    results = await fetch_active_guardrails(org_id, repo_id, pool=pool)
    assert [r["severity"] for r in results] == ["strict", "warning", "info"]


@pytest.mark.asyncio
async def test_fetch_returns_global_and_repo_rules_excluding_inactive():
    """Acceptance: global org rules + repo-specific rules returned; inactive excluded."""
    org_id = uuid.uuid4()
    other_repo = uuid.uuid4()

    g_global = {**make_guardrail("strict"), "org_id": org_id, "repo_id": None}
    g_repo = {**make_guardrail("info"), "org_id": org_id, "repo_id": uuid.uuid4()}
    g_other_repo = {**make_guardrail("info"), "org_id": org_id, "repo_id": other_repo}

    conn = GuardrailMockConnection(rows=[g_global, g_repo, g_other_repo])
    pool = GuardrailMockPool(conn)

    results = await fetch_active_guardrails(org_id, g_repo["repo_id"], pool=pool)

    ids = {r["id"] for r in results}
    assert ids == {g_global["id"], g_repo["id"]}

    # Inactive filtering and repo scoping are enforced by the SQL itself.
    query_sql, _ = conn.executed_queries[0]
    assert "is_active = true" in query_sql
    assert "(repo_id IS NULL OR repo_id = $2)" in query_sql


@pytest.mark.asyncio
async def test_fetch_active_guardrails_tenant_isolation():
    org_a = uuid.uuid4()
    org_b = uuid.uuid4()
    repo_a = uuid.uuid4()
    repo_b = uuid.uuid4()

    g_a = {**make_guardrail("strict"), "org_id": org_a, "repo_id": repo_a}
    g_b = {**make_guardrail("strict"), "org_id": org_b, "repo_id": repo_b}

    conn = GuardrailMockConnection(rows=[g_a, g_b])
    pool = GuardrailMockPool(conn)

    results_a = await fetch_active_guardrails(org_a, repo_a, pool=pool)
    assert len(results_a) == 1
    assert results_a[0]["id"] == g_a["id"]


# -----------------------------------------------------------------------------
# Unit Tests: retrieve_relevant_context
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_retrieve_relevant_context_forwards_to_search(monkeypatch):
    repo_id = uuid.uuid4()
    fake_vector = [0.1] * 1536
    fake_chunks = [make_chunk(0.92)]

    async def mock_embed_query(query: str):
        return fake_vector

    async def mock_search_repository(repo_id, query_vector, limit, pool=None):
        return fake_chunks

    monkeypatch.setattr("app.ai.context_assembler.embed_query", mock_embed_query)
    monkeypatch.setattr("app.ai.context_assembler.search_repository", mock_search_repository)

    chunks = await retrieve_relevant_context(repo_id, "how do we authenticate users?")
    assert len(chunks) == 1
    assert chunks[0]["similarity"] == 0.92


# -----------------------------------------------------------------------------
# Unit Tests: build_system_prompt formatting
# -----------------------------------------------------------------------------


def test_prompt_contains_identity_guardrails_and_rag_sections():
    guardrails = [
        {
            "id": "1",
            "name": "No secrets",
            "description": "Never commit API keys.",
            "severity": "strict",
        },
        {
            "id": "2",
            "name": "Type hints",
            "description": "All functions typed.",
            "severity": "warning",
        },
    ]
    chunks = [make_chunk(0.95, "export function login() {}")]

    messages = build_system_prompt(guardrails, chunks)
    prompt = messages[0]["content"]

    assert "<StrictRules>" in prompt and "</StrictRules>" in prompt
    assert "<Guidelines>" in prompt and "</Guidelines>" in prompt
    assert "<RepositoryContext>" in prompt and "</RepositoryContext>" in prompt
    assert "No secrets: Never commit API keys." in prompt
    assert "export function login() {}" in prompt
    assert messages[0]["role"] == "system"
    assert len(messages) == 1


def test_prompt_omits_empty_sections():
    messages = build_system_prompt([], [])
    prompt = messages[0]["content"]

    assert "<StrictRules>" not in prompt
    assert "<Guidelines>" not in prompt
    assert "<InfoNotes>" not in prompt
    assert "<RepositoryContext>" not in prompt
    assert "Project Brain" in prompt


def test_prompt_puts_guardrails_after_rag_context():
    guardrails = [
        {"id": "1", "name": "Rule", "description": "Desc", "severity": "strict"},
    ]
    chunks = [make_chunk(0.9)]

    prompt = build_system_prompt(guardrails, chunks)[0]["content"]

    assert prompt.index("<RepositoryContext>") < prompt.index("<StrictRules>")
    assert prompt.rindex("</StrictRules>") > prompt.rindex("</Chunk>")


def test_massive_guardrail_list_capped_prioritizing_strict(caplog):
    guardrails = [
        *[
            {"id": str(i), "name": f"i{i}", "description": "d", "severity": "info"}
            for i in range(30)
        ],
        *[
            {"id": str(i), "name": f"w{i}", "description": "d", "severity": "warning"}
            for i in range(30)
        ],
        *[
            {"id": str(i), "name": f"s{i}", "description": "d", "severity": "strict"}
            for i in range(30)
        ],
    ]

    with caplog.at_level("WARNING"):
        messages = build_system_prompt(guardrails, [], token_budget=100_000)

    prompt = messages[0]["content"]
    assert prompt.count("- s") == 30
    assert "- w" in prompt and "- i" not in prompt
    assert any("capping" in record.message for record in caplog.records)


# -----------------------------------------------------------------------------
# The Token Truncation Test (task acceptance criteria)
# -----------------------------------------------------------------------------


def test_token_budget_truncates_chunks_never_guardrails():
    guardrails = [
        {
            "id": "1",
            "name": "Mandatory rule",
            "description": "Always enforce this.",
            "severity": "strict",
        },
        {
            "id": "2",
            "name": "Soft rule",
            "description": "Prefer this style.",
            "severity": "warning",
        },
    ]
    filler = "word " * 500
    chunks = [make_chunk(similarity=1.0 - i * 0.05, text=f"chunk-{i} {filler}") for i in range(15)]

    messages = build_system_prompt(guardrails, chunks, token_budget=2000)
    prompt = messages[0]["content"]

    assert "Always enforce this." in prompt
    assert "Prefer this style." in prompt

    kept = sum(1 for i in range(15) if f"chunk-{i} " in prompt)
    assert 1 <= kept <= 3, f"expected 1-3 chunks kept, got {kept}"
    assert "chunk-14" not in prompt


def test_guardrails_survive_even_absurdly_small_budget():
    guardrails = [
        {
            "id": "1",
            "name": "Critical",
            "description": "Block everything unsafe.",
            "severity": "strict",
        }
    ]
    huge_chunk = make_chunk(0.99, text="x" * 50_000)

    prompt = build_system_prompt(guardrails, [huge_chunk], token_budget=100)[0]["content"]

    assert "Block everything unsafe." in prompt
    assert "xxxxx" not in prompt


# -----------------------------------------------------------------------------
# Tokenizer fallback (offline resilience)
# -----------------------------------------------------------------------------


def test_unknown_model_falls_back_to_default_encoding():
    guardrails = [{"id": "1", "name": "R", "description": "D", "severity": "info"}]

    messages = build_system_prompt(guardrails, [], token_budget=10_000, model="not-a-real-model")

    assert "Project Brain" in messages[0]["content"]


def test_hard_cap_constant_is_sane():
    assert GUARDRAIL_HARD_CAP == 50
