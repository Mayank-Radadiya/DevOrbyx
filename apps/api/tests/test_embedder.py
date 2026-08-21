import json
import uuid
from typing import Any

import httpx
import pytest

from app.core.config import settings
from app.ingestion.embedder import (
    EXPECTED_EMBEDDING_DIMENSION,
    EmbeddingDimensionMismatchError,
    EmbeddingProxyError,
    EmbeddingProxyRateLimitError,
    build_chunk_metadata,
    call_litellm_embeddings,
    create_batches,
    generate_and_store_embeddings,
    normalize_uuid,
    sanitize_chunks,
)
from app.main import app
from app.schemas.chunk import CodeChunk

AUTH_HEADER = {"X-Internal-Secret": settings.INTERNAL_API_SECRET}


# -----------------------------------------------------------------------------
# Mock Database Infrastructure Fixtures
# -----------------------------------------------------------------------------


class MockAsyncpgConnection:
    """In-memory asyncpg mock connection simulating transaction and executemany."""

    def __init__(self, should_fail_executemany: bool = False):
        self.rows: list[dict[str, Any]] = []
        self.transaction_started = False
        self.transaction_committed = False
        self.transaction_rolled_back = False
        self.should_fail_executemany = should_fail_executemany
        self.executed_queries: list[tuple[str, list[Any]]] = []

    def transaction(self):
        parent = self

        class MockTransactionContext:
            async def __aenter__(self):
                parent.transaction_started = True
                return parent

            async def __aexit__(self, exc_type, exc_val, exc_tb):
                if exc_type is not None:
                    parent.transaction_rolled_back = True
                    parent.transaction_committed = False
                else:
                    parent.transaction_committed = True
                return False  # Do not suppress exceptions

        return MockTransactionContext()

    async def executemany(self, query: str, records: list[tuple[Any, ...]]):
        self.executed_queries.append((query, records))
        if self.should_fail_executemany:
            raise RuntimeError("Simulated database write error during bulk insert")

        for record in records:
            # record: (id, repo_id, chunk_type, file_path, chunk_text, vector_str, meta, sha)
            self.rows.append(
                {
                    "id": record[0],
                    "repo_id": record[1],
                    "chunk_type": record[2],
                    "file_path": record[3],
                    "chunk_text": record[4],
                    "embedding": record[5],
                    "metadata": json.loads(record[6]) if isinstance(record[6], str) else record[6],
                    "repo_commit_sha": record[7],
                }
            )

    async def fetch(self, query: str, *args):
        # Return all stored rows for assertions
        return self.rows


class MockAsyncpgPool:
    """Mock asyncpg pool that hands out MockAsyncpgConnection instances."""

    def __init__(self, connection: MockAsyncpgConnection | None = None):
        self.connection = connection or MockAsyncpgConnection()

    def acquire(self):
        conn = self.connection

        class MockAcquireContext:
            async def __aenter__(self):
                return conn

            async def __aexit__(self, exc_type, exc_val, exc_tb):
                pass

        return MockAcquireContext()


def make_dummy_embedding(
    dim: int = EXPECTED_EMBEDDING_DIMENSION, value: float = 0.05
) -> list[float]:
    """Helper to generate dummy vector of precise dimension."""
    return [value] * dim


# -----------------------------------------------------------------------------
# 1. The Batching & DB Integration Test (Definition of Done Requirement)
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_batching_and_db_integration_25_chunks():
    """Definition of Done Test: Passes 25 mock chunks to generate_and_store_embeddings.

    Mocks HTTP response from LiteLLM proxy to return 1536-dimension vectors.
    Asserts:
      - LiteLLM proxy receives batches.
      - Exactly 25 rows inserted into mock database.
      - repo_id and repo_commit_sha correctly match.
      - metadata JSON contains start_line, end_line, entity_name.
    """
    repo_id = str(uuid.uuid4())
    commit_sha = "abc123def4567890123456789012345678901234"

    # Create 25 mock chunks
    mock_chunks = [
        {
            "file_path": f"src/module_{i}.py",
            "chunk_text": f"def function_{i}():\n    return {i}",
            "entity_name": f"function_{i}",
            "start_line": i * 10 + 1,
            "end_line": i * 10 + 5,
            "chunk_type": "function",
            "language": "python",
        }
        for i in range(25)
    ]

    mock_conn = MockAsyncpgConnection()
    mock_pool = MockAsyncpgPool(mock_conn)

    # Mock LiteLLM HTTP client
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path in ("/embeddings", "/v1/embeddings")
        body = json.loads(request.content.decode("utf-8"))
        assert body["model"] == "text-embedding-3-small"
        input_texts = body["input"]
        assert len(input_texts) <= 10  # Given batch_size=10

        data = [
            {
                "object": "embedding",
                "index": idx,
                "embedding": make_dummy_embedding(EXPECTED_EMBEDDING_DIMENSION, 0.01 * (idx + 1)),
            }
            for idx in range(len(input_texts))
        ]
        return httpx.Response(
            200,
            json={"object": "list", "data": data, "model": "text-embedding-3-small"},
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        result = await generate_and_store_embeddings(
            repo_id=repo_id,
            commit_sha=commit_sha,
            chunks=mock_chunks,
            batch_size=10,
            pool=mock_pool,  # type: ignore[arg-type]
            client=client,
        )

    # Validate returned summary
    assert result["status"] == "success"
    assert result["repo_id"] == repo_id
    assert result["repo_commit_sha"] == commit_sha
    assert result["chunks_received"] == 25
    assert result["chunks_embedded"] == 25
    assert result["embeddings_stored"] == 25
    assert result["batches_processed"] == 3  # 10 + 10 + 5 = 25

    # Query mock database connection
    db_rows = await mock_conn.fetch("SELECT * FROM embeddings")
    assert len(db_rows) == 25
    assert mock_conn.transaction_committed is True
    assert mock_conn.transaction_rolled_back is False

    # Validate individual row properties
    for idx, row in enumerate(db_rows):
        assert str(row["repo_id"]) == repo_id
        assert row["repo_commit_sha"] == commit_sha
        assert row["chunk_type"] == "code"
        assert row["file_path"] == f"src/module_{idx}.py"
        assert f"def function_{idx}" in row["chunk_text"]
        assert row["embedding"].startswith("[") and row["embedding"].endswith("]")

        # Check metadata JSON fields
        meta = row["metadata"]
        assert meta["entity_name"] == f"function_{idx}"
        assert meta["file_path"] == f"src/module_{idx}.py"
        assert meta["start_line"] == idx * 10 + 1
        assert meta["end_line"] == idx * 10 + 5
        assert meta["language"] == "python"
        assert meta["commit_sha"] == commit_sha


@pytest.mark.asyncio
async def test_batching_and_db_integration_100_chunks():
    """Definition of Done Test: Passes 100 mock chunks in batches of 50.

    Asserts exactly 100 rows inserted with 2 batch calls.
    """
    repo_id = str(uuid.uuid4())
    commit_sha = "100chunkcommitsha00000000000000000000000"

    mock_chunks = [
        CodeChunk(
            file_path=f"lib/file_{i}.ts",
            chunk_text=f"export class Service{i} {{ run() {{ return {i}; }} }}",
            entity_name=f"Service{i}",
            start_line=1,
            end_line=5,
            chunk_type="class",
            language="typescript",
        )
        for i in range(100)
    ]

    mock_conn = MockAsyncpgConnection()
    mock_pool = MockAsyncpgPool(mock_conn)

    batch_call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal batch_call_count
        batch_call_count += 1
        body = json.loads(request.content.decode("utf-8"))
        input_texts = body["input"]
        assert len(input_texts) == 50

        data = [
            {
                "object": "embedding",
                "index": idx,
                "embedding": make_dummy_embedding(EXPECTED_EMBEDDING_DIMENSION, 0.05),
            }
            for idx in range(len(input_texts))
        ]
        return httpx.Response(
            200,
            json={"object": "list", "data": data, "model": "text-embedding-3-small"},
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        result = await generate_and_store_embeddings(
            repo_id=repo_id,
            commit_sha=commit_sha,
            chunks=mock_chunks,
            batch_size=50,
            pool=mock_pool,  # type: ignore[arg-type]
            client=client,
        )

    assert result["chunks_received"] == 100
    assert result["chunks_embedded"] == 100
    assert result["embeddings_stored"] == 100
    assert result["batches_processed"] == 2
    assert batch_call_count == 2

    db_rows = await mock_conn.fetch("SELECT * FROM embeddings")
    assert len(db_rows) == 100
    assert mock_conn.transaction_committed is True


# -----------------------------------------------------------------------------
# 2. Retry Mechanism & Backoff Tests (HTTP 429 Handling)
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_retry_on_simulated_429_eventual_success():
    """Test exponential backoff retrying on simulated 429 rate limit responses.

    Simulates:
      - Call 1: HTTP 429 (Rate Limit) with Retry-After: 0.01
      - Call 2: HTTP 429 (Rate Limit)
      - Call 3: HTTP 200 (Success)
    Asserts:
      - Embedder recovers and completes successfully.
    """
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return httpx.Response(
                429,
                text="Rate limit reached: tokens per minute (TPM)",
                headers={"Retry-After": "0.01"},
            )
        elif call_count == 2:
            return httpx.Response(
                429,
                text="Rate limit reached: requests per minute (RPM)",
            )
        else:
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "index": 0,
                            "embedding": make_dummy_embedding(EXPECTED_EMBEDDING_DIMENSION),
                        }
                    ]
                },
            )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        embeddings = await call_litellm_embeddings(
            texts=["const a = 1;"],
            client=client,
            initial_backoff=0.01,
            max_retries=3,
        )

    assert len(embeddings) == 1
    assert len(embeddings[0]) == EXPECTED_EMBEDDING_DIMENSION
    assert call_count == 3


@pytest.mark.asyncio
async def test_retry_on_simulated_429_exhaustion():
    """Test that exhausted 429 retries raise EmbeddingProxyRateLimitError."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(
            429,
            text="Persistent Rate Limit Exceeded",
            headers={"Retry-After": "0.01"},
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        with pytest.raises(EmbeddingProxyRateLimitError) as exc_info:
            await call_litellm_embeddings(
                texts=["const a = 1;"],
                client=client,
                initial_backoff=0.01,
                max_retries=2,
            )

    assert "rate limit (429) exceeded after 2 retries" in str(exc_info.value)
    assert call_count == 3  # Initial + 2 retries


@pytest.mark.asyncio
async def test_retry_on_5xx_server_errors():
    """Test retry backoff on 500/502/503/504 server errors from LiteLLM proxy."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        if call_count < 3:
            return httpx.Response(502, text="Bad Gateway to upstream LLM")
        return httpx.Response(
            200,
            json={
                "data": [
                    {
                        "index": 0,
                        "embedding": make_dummy_embedding(EXPECTED_EMBEDDING_DIMENSION),
                    }
                ]
            },
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        embeddings = await call_litellm_embeddings(
            texts=["test chunk"],
            client=client,
            initial_backoff=0.01,
            max_retries=3,
        )

    assert len(embeddings) == 1
    assert call_count == 3


@pytest.mark.asyncio
async def test_non_retryable_client_error():
    """Test that 400 Bad Request / 401 Unauthorized are not retried."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(401, text="Invalid API key")

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        with pytest.raises(EmbeddingProxyError) as exc_info:
            await call_litellm_embeddings(
                texts=["test chunk"],
                client=client,
                initial_backoff=0.01,
                max_retries=3,
            )

    assert "HTTP 401" in str(exc_info.value)
    assert call_count == 1  # Fails immediately without retries


# -----------------------------------------------------------------------------
# 3. Dimension Strictness & Validation Tests
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_dimension_strictness_mismatch():
    """Assert that LiteLLM returning a non-1536 vector raises EmbeddingDimensionMismatchError."""
    # Model returns 768 dimensions instead of 1536
    wrong_dimension = 768

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "data": [
                    {
                        "index": 0,
                        "embedding": make_dummy_embedding(dim=wrong_dimension),
                    }
                ]
            },
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        with pytest.raises(EmbeddingDimensionMismatchError) as exc_info:
            await call_litellm_embeddings(
                texts=["function test() {}"],
                client=client,
            )

    assert f"expected {EXPECTED_EMBEDDING_DIMENSION}, got {wrong_dimension}" in str(exc_info.value)


# -----------------------------------------------------------------------------
# 4. Edge Cases: Empty Chunks Handling
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_empty_chunks_stripped_before_proxy():
    """Test that empty or whitespace-only chunks are stripped before sending to LiteLLM."""
    chunks = [
        {"file_path": "a.py", "chunk_text": "def foo(): pass"},
        {"file_path": "b.py", "chunk_text": ""},  # empty
        {"file_path": "c.py", "chunk_text": "   \n\t  "},  # whitespace only
        {"file_path": "d.py", "chunk_text": "class Bar: pass"},
    ]

    mock_conn = MockAsyncpgConnection()
    mock_pool = MockAsyncpgPool(mock_conn)

    received_texts = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        nonlocal received_texts
        received_texts = body["input"]
        return httpx.Response(
            200,
            json={
                "data": [
                    {"index": i, "embedding": make_dummy_embedding(EXPECTED_EMBEDDING_DIMENSION)}
                    for i in range(len(received_texts))
                ]
            },
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        result = await generate_and_store_embeddings(
            repo_id="test-repo-123",
            commit_sha="sha123",
            chunks=chunks,
            pool=mock_pool,  # type: ignore[arg-type]
            client=client,
        )

    assert result["chunks_received"] == 4
    assert result["chunks_embedded"] == 2
    assert result["embeddings_stored"] == 2
    assert len(received_texts) == 2
    assert received_texts == ["def foo(): pass", "class Bar: pass"]
    assert len(mock_conn.rows) == 2


@pytest.mark.asyncio
async def test_all_chunks_empty_no_proxy_call():
    """Test when all chunks are empty, no HTTP or DB calls are executed."""
    chunks = [
        {"file_path": "empty1.py", "chunk_text": ""},
        {"file_path": "empty2.py", "chunk_text": "   \n"},
    ]

    mock_conn = MockAsyncpgConnection()
    mock_pool = MockAsyncpgPool(mock_conn)

    result = await generate_and_store_embeddings(
        repo_id="test-repo-empty",
        commit_sha="shaempty",
        chunks=chunks,
        pool=mock_pool,  # type: ignore[arg-type]
    )

    assert result["chunks_received"] == 2
    assert result["chunks_embedded"] == 0
    assert result["embeddings_stored"] == 0
    assert len(mock_conn.rows) == 0


# -----------------------------------------------------------------------------
# 5. Database Integrity & Transaction Rollback Test
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_database_transaction_rollback_on_failure():
    """Test that if DB insertion fails, transaction rolls back cleanly."""
    chunks = [
        {"file_path": "src/a.py", "chunk_text": "def a(): pass"},
        {"file_path": "src/b.py", "chunk_text": "def b(): pass"},
    ]

    mock_conn = MockAsyncpgConnection(should_fail_executemany=True)
    mock_pool = MockAsyncpgPool(mock_conn)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "data": [
                    {"index": 0, "embedding": make_dummy_embedding(EXPECTED_EMBEDDING_DIMENSION)},
                    {"index": 1, "embedding": make_dummy_embedding(EXPECTED_EMBEDDING_DIMENSION)},
                ]
            },
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        with pytest.raises(RuntimeError, match="Simulated database write error"):
            await generate_and_store_embeddings(
                repo_id="test-rollback",
                commit_sha="rollbacksha",
                chunks=chunks,
                pool=mock_pool,  # type: ignore[arg-type]
                client=client,
            )

    assert mock_conn.transaction_rolled_back is True
    assert mock_conn.transaction_committed is False
    assert len(mock_conn.rows) == 0


# -----------------------------------------------------------------------------
# 6. Helper Unit Tests (Sanitization, Batching, Metadata)
# -----------------------------------------------------------------------------


def test_sanitize_chunks_utility():
    """Test chunk sanitization and normalization."""
    raw_chunks = [
        {"chunk_text": "valid chunk", "chunk_type": "doc", "file_path": "test.md"},
        {"text": "legacy text key", "chunk_type": "invalid_custom_type", "file_path": "test2.ts"},
        {"chunk_text": None, "file_path": "none.ts"},
        {"chunk_text": "   ", "file_path": "whitespace.ts"},
        "not-a-dict",  # Invalid type
    ]

    sanitized = sanitize_chunks(raw_chunks)  # type: ignore[arg-type]
    assert len(sanitized) == 2
    assert sanitized[0]["chunk_text"] == "valid chunk"
    assert sanitized[0]["chunk_type"] == "doc"
    assert sanitized[1]["chunk_text"] == "legacy text key"
    assert sanitized[1]["chunk_type"] == "code"  # Normalized from invalid_custom_type


def test_create_batches_utility():
    """Test list slicing into batches."""
    items = list(range(25))
    batches = create_batches(items, batch_size=10)
    assert len(batches) == 3
    assert len(batches[0]) == 10
    assert len(batches[1]) == 10
    assert len(batches[2]) == 5

    # Edge case: zero or negative batch size falls back to default
    assert len(create_batches(items, batch_size=0)) == 1


def test_normalize_uuid_utility():
    """Test UUID parsing and deterministic hashing."""
    u = uuid.uuid4()
    assert normalize_uuid(u) == u
    assert normalize_uuid(str(u)) == u

    # Arbitrary non-UUID string gets deterministically converted to valid UUID5
    u5 = normalize_uuid("repo-name-123")
    assert isinstance(u5, uuid.UUID)
    assert normalize_uuid("repo-name-123") == u5


def test_build_chunk_metadata_utility():
    """Test EmbeddingMetadata structure matching TypeScript shared schema."""
    chunk = {
        "file_path": "src/services/auth.ts",
        "start_line": 10,
        "end_line": 50,
        "entity_name": "AuthService",
        "language": "typescript",
        "chunk_type": "class",
        "custom_tag": "security_critical",
    }
    repo_id = uuid.uuid4()
    meta = build_chunk_metadata(chunk, commit_sha="abcdef1234", repo_id=repo_id)

    assert meta["file_path"] == "src/services/auth.ts"
    assert meta["filePath"] == "src/services/auth.ts"
    assert meta["start_line"] == 10
    assert meta["startLine"] == 10
    assert meta["end_line"] == 50
    assert meta["endLine"] == 50
    assert meta["entity_name"] == "AuthService"
    assert meta["entityName"] == "AuthService"
    assert meta["language"] == "typescript"
    assert meta["chunk_type"] == "class"
    assert meta["chunkType"] == "class"
    assert meta["commit_sha"] == "abcdef1234"
    assert meta["commitSha"] == "abcdef1234"
    assert meta["repo_id"] == str(repo_id)
    assert meta["repoId"] == str(repo_id)
    assert meta["custom_tag"] == "security_critical"


# -----------------------------------------------------------------------------
# 7. FastAPI Endpoint Integration Tests (POST /api/internal/repos/{repo_id}/embed)
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_embed_endpoint_authorized_success(monkeypatch):
    """Test POST /api/internal/repos/{repo_id}/embed with valid X-Internal-Secret."""
    repo_id = str(uuid.uuid4())
    mock_conn = MockAsyncpgConnection()
    mock_pool = MockAsyncpgPool(mock_conn)

    async def mock_get_db_pool():
        return mock_pool

    monkeypatch.setattr("app.ingestion.embedder.get_db_pool", mock_get_db_pool)

    def mock_proxy_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        input_texts = body["input"]
        return httpx.Response(
            200,
            json={
                "data": [
                    {"index": i, "embedding": make_dummy_embedding(EXPECTED_EMBEDDING_DIMENSION)}
                    for i in range(len(input_texts))
                ]
            },
        )

    # Monkeypatch httpx.AsyncClient in embedder
    orig_async_client = httpx.AsyncClient

    def mock_async_client_factory(*args, **kwargs):
        if "transport" not in kwargs:
            kwargs["transport"] = httpx.MockTransport(mock_proxy_handler)
        return orig_async_client(*args, **kwargs)

    monkeypatch.setattr("app.ingestion.embedder.httpx.AsyncClient", mock_async_client_factory)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        payload = {
            "commit_sha": "e1f2a3b4c5d6e7f8091a2b3c4d5e6f7a8b9c0d1e",
            "chunks": [
                {
                    "file_path": "app/main.py",
                    "chunk_text": "app = FastAPI()",
                    "entity_name": "app",
                    "start_line": 1,
                    "end_line": 2,
                    "chunk_type": "code",
                    "language": "python",
                }
            ],
            "batch_size": 10,
            "model": "text-embedding-3-small",
        }

        res = await client.post(
            f"/api/internal/repos/{repo_id}/embed",
            json=payload,
            headers=AUTH_HEADER,
        )

    assert res.status_code == 200, res.text
    data = res.json()
    assert data["status"] == "success"
    assert data["repo_id"] == repo_id
    assert data["chunks_received"] == 1
    assert data["chunks_embedded"] == 1
    assert data["embeddings_stored"] == 1
    assert data["batches_processed"] == 1


@pytest.mark.asyncio
async def test_embed_endpoint_authentication():
    """Test auth verification for internal embedding route."""
    repo_id = str(uuid.uuid4())
    payload = {
        "commit_sha": "abc12345",
        "chunks": [{"file_path": "a.py", "chunk_text": "x = 1", "start_line": 1, "end_line": 1}],
    }

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        # Missing header -> 401
        res_no_auth = await client.post(f"/api/internal/repos/{repo_id}/embed", json=payload)
        assert res_no_auth.status_code == 401

        # Invalid header -> 403
        res_invalid_auth = await client.post(
            f"/api/internal/repos/{repo_id}/embed",
            json=payload,
            headers={"X-Internal-Secret": "invalid_secret_value"},
        )
        assert res_invalid_auth.status_code == 403
