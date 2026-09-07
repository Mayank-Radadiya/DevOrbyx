"""Unit tests for the Auto-Documentation Generator (Task 189)."""

from __future__ import annotations

import uuid
from typing import Any
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from temporalio import activity
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.docs_activities import (
    ensure_required_headers,
    retrieve_all_docs_context_activity,
    retrieve_patterns_context_activity,
    save_docs_activity,
    synthesize_docs_activity,
    targeted_rag_search,
)
from app.workflows.docs_workflow import GenerateDocsInput, GenerateDocsWorkflow

REPO_ID = str(uuid.uuid4())
ORG_ID = str(uuid.uuid4())


# =============================================================================
# 1. Synthesis Activity & Section Generation Tests (Suggested Tests)
# =============================================================================


@pytest.mark.asyncio
async def test_section_generation_with_fake_routes_and_modules():
    """The Section Generation Test:

    Provides mocked RAG chunks containing fake API routes and a fake module structure.
    Asserts that the resulting Markdown string contains headers for:
      - ## Architecture Overview
      - ## Module Descriptions
      - ## API Surface
      - ## Key Patterns
    and that the fake API routes and modules are present in the output.
    """
    fake_api_routes = [
        "GET /api/v1/fake/users - Retrieve user list",
        "POST /api/v1/fake/checkout - Process user payments",
        "DELETE /api/v1/fake/items/{id} - Delete catalog item",
    ]
    fake_modules = [
        "apps/workers/queue_manager.py - Manages background worker task queues",
        "packages/db/schema.ts - Defines Drizzle ORM PostgreSQL schema",
        "apps/api/routers/search.py - Exposes vector search HTTP endpoints",
    ]

    mock_contexts = {
        "architecture": [
            {
                "id": "c1",
                "chunk_type": "code",
                "file_path": "apps/api/main.py",
                "chunk_text": "app = FastAPI(title='DevOrbyx API')\napp.include_router(search)",
            }
        ],
        "modules": [
            {
                "id": "c2",
                "chunk_type": "code",
                "file_path": "packages/db/schema.ts",
                "chunk_text": "\n".join(fake_modules),
            }
        ],
        "api_surface": [
            {
                "id": "c3",
                "chunk_type": "code",
                "file_path": "apps/api/routers/fake.py",
                "chunk_text": "\n".join(fake_api_routes),
            }
        ],
        "patterns": [
            {
                "id": "c4",
                "chunk_type": "doc",
                "file_path": ".devorbit/rules.md",
                "chunk_text": "Standing Rule: All endpoints must enforce tenant isolation.",
            }
        ],
    }

    mock_llm_markdown = """# Project Documentation

## Architecture Overview
DevOrbyx utilizes an asynchronous distributed pipeline architecture with FastAPI and Temporal.

## Module Descriptions
The codebase is modularized across:
- `apps/workers/queue_manager.py`: Manages background worker task queues.
- `packages/db/schema.ts`: Defines Drizzle ORM PostgreSQL schema.
- `apps/api/routers/search.py`: Exposes vector search HTTP endpoints.

## API Surface
The following public endpoints are exposed:
- `GET /api/v1/fake/users`: Retrieve user list.
- `POST /api/v1/fake/checkout`: Process user payments.
- `DELETE /api/v1/fake/items/{id}`: Delete catalog item.

## Key Patterns
- Tenant isolation enforced strictly via `org_id`.
- Explicit error handling with structured JSON responses.
"""

    mock_client = AsyncMock(spec=httpx.AsyncClient)
    mock_response = AsyncMock(spec=httpx.Response)
    mock_response.status_code = 200
    mock_response.json.return_value = {
        "choices": [{"message": {"content": mock_llm_markdown}}],
        "model": "gpt-4o",
    }
    mock_client.post.return_value = mock_response

    result_markdown = await synthesize_docs_activity(
        repo_id=REPO_ID,
        contexts=mock_contexts,
        org_id=ORG_ID,
        repo_name="Acme/DemoRepo",
        client=mock_client,
    )

    # Assert all four required level 2 headers exist
    assert "## Architecture Overview" in result_markdown
    assert "## Module Descriptions" in result_markdown
    assert "## API Surface" in result_markdown
    assert "## Key Patterns" in result_markdown

    # Assert fake API routes are present in the output
    assert "GET /api/v1/fake/users" in result_markdown
    assert "POST /api/v1/fake/checkout" in result_markdown
    assert "DELETE /api/v1/fake/items/{id}" in result_markdown

    # Assert fake module structure is present
    assert "queue_manager.py" in result_markdown
    assert "schema.ts" in result_markdown


@pytest.mark.asyncio
async def test_insufficient_context_handles_no_api_surface():
    """Edge Case:

    If RAG retrieval returns no API chunks, the synthesis output must explicitly
    state 'No public API surface detected' rather than hallucinating endpoints.
    """
    mock_contexts = {
        "architecture": [
            {
                "id": "c1",
                "chunk_type": "code",
                "file_path": "README.md",
                "chunk_text": "CLI utility for image transformation.",
            }
        ],
        "modules": [
            {
                "id": "c2",
                "chunk_type": "code",
                "file_path": "transformer.py",
                "chunk_text": "class Transformer: pass",
            }
        ],
        "api_surface": [],  # Completely empty API context
        "patterns": [],
    }

    mock_llm_markdown = """# Project Documentation

## Architecture Overview
A standalone CLI utility for local processing.

## Module Descriptions
`transformer.py` handles image transformations.

## API Surface
No public API surface detected.

## Key Patterns
Functional pipeline design.
"""

    mock_client = AsyncMock(spec=httpx.AsyncClient)
    mock_response = AsyncMock(spec=httpx.Response)
    mock_response.status_code = 200
    mock_response.json.return_value = {
        "choices": [{"message": {"content": mock_llm_markdown}}],
        "model": "gpt-4o",
    }
    mock_client.post.return_value = mock_response

    result_markdown = await synthesize_docs_activity(
        repo_id=REPO_ID,
        contexts=mock_contexts,
        org_id=ORG_ID,
        client=mock_client,
    )

    assert "## Architecture Overview" in result_markdown
    assert "## Module Descriptions" in result_markdown
    assert "## API Surface" in result_markdown
    assert "## Key Patterns" in result_markdown
    assert "No public API surface detected" in result_markdown


def test_ensure_required_headers_adds_missing_sections():
    """Verifies that ensure_required_headers guarantees all 4 sections."""
    partial = (
        "## Architecture Overview\nSystem is scalable.\n\n## Module Descriptions\nCore modules."
    )
    full = ensure_required_headers(partial)

    assert "## Architecture Overview" in full
    assert "## Module Descriptions" in full
    assert "## API Surface" in full
    assert "## Key Patterns" in full
    assert "No public API surface detected." in full
    assert "No key patterns detected." in full


@pytest.mark.asyncio
async def test_synthesis_fallback_on_network_failure():
    """Verifies that synthesis returns valid fallback Markdown if LiteLLM exhausts retries."""
    mock_client = AsyncMock(spec=httpx.AsyncClient)
    mock_client.post.side_effect = httpx.ConnectError("Connection refused")

    result_markdown = await synthesize_docs_activity(
        repo_id=REPO_ID,
        contexts={},
        org_id=ORG_ID,
        repo_name="Acme/DemoRepo",
        client=mock_client,
        max_retries=1,
        initial_backoff=0.01,
    )

    assert "## Architecture Overview" in result_markdown
    assert "## Module Descriptions" in result_markdown
    assert "## API Surface" in result_markdown
    assert "## Key Patterns" in result_markdown
    assert "No public API surface detected." in result_markdown


# =============================================================================
# 2. Targeted RAG Retrieval Activity Tests
# =============================================================================


@pytest.mark.asyncio
async def test_targeted_rag_search():
    """Tests targeted RAG search calling embed_query and search_repository."""
    fake_vector = [0.1] * 1536
    fake_results = [
        {
            "id": "uuid-1",
            "chunk_type": "code",
            "file_path": "main.py",
            "chunk_text": "print('hello')",
            "metadata": {},
            "similarity": 0.95,
        }
    ]

    mock_embed = AsyncMock(return_value=fake_vector)
    mock_search = AsyncMock(return_value=fake_results)
    with (
        patch("app.activities.docs_activities.embed_query", mock_embed),
        patch("app.activities.docs_activities.search_repository", mock_search),
    ):
        results = await targeted_rag_search(
            repo_id=REPO_ID,
            query="test query",
            limit=5,
            org_id=ORG_ID,
        )

        mock_embed.assert_awaited_once_with("test query", org_id=ORG_ID)
        mock_search.assert_awaited_once_with(
            repo_id=REPO_ID,
            query_vector=fake_vector,
            limit=5,
            pool=None,
        )
        assert len(results) == 1
        assert results[0]["file_path"] == "main.py"


@pytest.mark.asyncio
async def test_retrieve_patterns_context_augments_guardrails():
    """Verifies that retrieve_patterns_context_activity augments results with
    active guardrails (Task 172).
    """
    fake_vector = [0.1] * 1536
    fake_guardrails = [
        {
            "id": "g-1",
            "name": "no-hardcoded-secrets",
            "description": "Never commit plaintext keys",
            "severity": "strict",
        }
    ]

    mock_embed = AsyncMock(return_value=fake_vector)
    mock_search = AsyncMock(return_value=[])
    mock_guardrails = AsyncMock(return_value=fake_guardrails)
    with (
        patch("app.activities.docs_activities.embed_query", mock_embed),
        patch("app.activities.docs_activities.search_repository", mock_search),
        patch("app.activities.docs_activities.fetch_active_guardrails", mock_guardrails),
    ):
        chunks = await retrieve_patterns_context_activity(
            repo_id=REPO_ID,
            org_id=ORG_ID,
            limit=5,
        )

        assert len(chunks) == 1
        assert chunks[0]["file_path"] == ".devorbit/standing-rules"
        assert "no-hardcoded-secrets" in chunks[0]["chunk_text"]


@pytest.mark.asyncio
async def test_retrieve_all_docs_context_activity_concurrent():
    """Verifies that retrieve_all_docs_context_activity returns all 4 categories."""
    fake_vector = [0.1] * 1536
    with (
        patch("app.activities.docs_activities.embed_query", AsyncMock(return_value=fake_vector)),
        patch("app.activities.docs_activities.search_repository", AsyncMock(return_value=[])),
        patch("app.activities.docs_activities.fetch_active_guardrails", AsyncMock(return_value=[])),
    ):
        all_contexts = await retrieve_all_docs_context_activity(
            repo_id=REPO_ID,
            org_id=ORG_ID,
        )

        assert "architecture" in all_contexts
        assert "modules" in all_contexts
        assert "api_surface" in all_contexts
        assert "patterns" in all_contexts


# =============================================================================
# 3. Save Docs Activity & Workflow Tests
# =============================================================================


class MockPool:
    def __init__(self, conn):
        self.conn = conn

    def acquire(self):
        conn = self.conn

        class MockAcquireContext:
            async def __aenter__(self):
                return conn

            async def __aexit__(self, *args):
                pass

        return MockAcquireContext()


@pytest.mark.asyncio
async def test_save_docs_activity():
    """Verifies save_docs_activity execution and return shape."""
    mock_conn = AsyncMock()
    mock_pool = MockPool(mock_conn)

    with (
        patch("app.activities.docs_activities.get_db_pool", AsyncMock(return_value=mock_pool)),
        patch("app.activities.docs_activities.embed_query", AsyncMock(return_value=[0.1] * 1536)),
    ):
        res = await save_docs_activity(
            repo_id=REPO_ID,
            markdown_content="# Test Docs\n\n## Architecture Overview\nDetails.",
            org_id=ORG_ID,
        )

        assert res["status"] == "saved"
        assert res["repo_id"] == REPO_ID
        assert res["persisted_to_db"] is True
        mock_conn.execute.assert_awaited_once()


@pytest.mark.asyncio
async def test_generate_docs_workflow_run():
    """Verifies that GenerateDocsWorkflow orchestrates retrieval, synthesis, and save."""
    fake_markdown = (
        "# Project Documentation\n\n"
        "## Architecture Overview\nSystem overview.\n\n"
        "## Module Descriptions\nPrimary modules.\n\n"
        "## API Surface\nPublic endpoints.\n\n"
        "## Key Patterns\nProject conventions."
    )

    @activity.defn(name="retrieve_all_docs_context_activity")
    async def mock_retrieve(repo_id: str, org_id: str | None = None) -> dict[str, Any]:
        return {
            "architecture": [{"chunk_text": "Arch"}],
            "modules": [{"chunk_text": "Modules"}],
            "api_surface": [{"chunk_text": "API"}],
            "patterns": [{"chunk_text": "Patterns"}],
        }

    @activity.defn(name="synthesize_docs_activity")
    async def mock_synthesize(
        repo_id: str,
        contexts: dict[str, Any],
        org_id: str | None = None,
        repo_name: str | None = None,
        model: str = "gpt-4o",
    ) -> str:
        return fake_markdown

    @activity.defn(name="save_docs_activity")
    async def mock_save(
        repo_id: str,
        markdown_content: str,
        org_id: str | None = None,
        commit_sha: str = "HEAD",
    ) -> dict[str, Any]:
        return {"status": "saved", "persisted_to_db": True}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-docs-gen-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[GenerateDocsWorkflow],
            activities=[mock_retrieve, mock_synthesize, mock_save],
        ):
            handle = await env.client.start_workflow(
                GenerateDocsWorkflow.run,
                GenerateDocsInput(
                    repo_id=REPO_ID,
                    org_id=ORG_ID,
                    repo_full_name="Acme/DemoRepo",
                ),
                id=f"docs-generate-{REPO_ID}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "completed"
    assert result["repo_id"] == REPO_ID
    assert result["markdown"] == fake_markdown
    assert result["persisted_to_db"] is True
