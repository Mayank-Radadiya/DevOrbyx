import json
import uuid
from typing import Any

import httpx
import pytest

from app.main import app
from app.retrieval.search import embed_query, search_repository

# -----------------------------------------------------------------------------
# Mock Database Infrastructure Fixtures (mirrors test_embedder.py conventions)
# -----------------------------------------------------------------------------


class SearchMockConnection:
    """In-memory asyncpg mock connection simulating pgvector SELECT queries.

    Seeds embedding rows and applies the same filtering semantics the real SQL
    uses: repo_id equality ($1), optional chunk_type equality, optional minimum
    similarity floor, ordered by descending similarity, LIMIT as final arg.
    """

    def __init__(self, rows: list[dict[str, Any]] | None = None):
        self.rows = rows or []
        self.executed_queries: list[tuple[str, list[Any]]] = []

    def transaction(self):  # pragma: no cover - searches never write
        raise NotImplementedError("Search mock is read-only")

    async def fetch(self, query: str, *args):
        self.executed_queries.append((query, list(args)))
        repo_id = args[0]
        limit = args[-1]

        results = [r for r in self.rows if r["repo_id"] == repo_id]

        # Optional chunk_type filter ($3)
        if "$3::chunk_type" in query and len(args) >= 3:
            results = [r for r in results if r["chunk_type"] == args[2]]

        # Optional min_similarity floor (last float8 param before LIMIT)
        for i, clause_arg in enumerate(args[1:], start=2):
            if isinstance(clause_arg, float) and f"${i}::float8" in query:
                results = [r for r in results if r["similarity"] >= clause_arg]

        # ORDER BY embedding <=> query DESC == similarity DESC
        results = sorted(results, key=lambda r: r["similarity"], reverse=True)
        return [
            {
                "id": r["id"],
                "chunk_type": r["chunk_type"],
                "file_path": r["file_path"],
                "chunk_text": r["chunk_text"],
                "metadata": r["metadata"],
                "similarity": r["similarity"],
            }
            for r in results[:limit]
        ]


class SearchMockPool:
    """Mock asyncpg pool handing out a SearchMockConnection."""

    def __init__(self, connection: SearchMockConnection | None = None):
        self.connection = connection or SearchMockConnection()

    def acquire(self):
        conn = self.connection

        class MockAcquireContext:
            async def __aenter__(self):
                return conn

            async def __aexit__(self, exc_type, exc_val, exc_tb):
                pass

        return MockAcquireContext()


def make_dummy_embedding(dim: int = 1536, center: float = 0.01) -> list[float]:
    """Deterministic near-uniform vector used as both query and stored embeddings."""
    return [center] * dim


def make_row(
    repo_id: uuid.UUID,
    similarity: float,
    chunk_type: str = "code",
    file_path: str | None = "src/auth/login.ts",
) -> dict[str, Any]:
    return {
        "id": str(uuid.uuid4()),
        "repo_id": repo_id,
        "chunk_type": chunk_type,
        "file_path": file_path,
        "chunk_text": f"chunk in {file_path} with similarity {similarity}",
        "metadata": {"filePath": file_path, "chunkType": chunk_type},
        "similarity": similarity,
    }


def install_mock_db(monkeypatch, conn: SearchMockConnection) -> None:
    monkeypatch.setattr("app.retrieval.search.get_db_pool", lambda: _async_pool(conn))


async def _async_pool(conn):
    return SearchMockPool(conn)


def install_mock_litellm(monkeypatch) -> None:
    """Point embed_query's HTTP calls at an in-process mock LiteLLM proxy."""

    async def mock_proxy_handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path in ("/embeddings", "/v1/embeddings")
        body = json.loads((await request.aread()).decode())
        inputs = body.get("input", [])
        if isinstance(inputs, str):
            inputs = [inputs]
        data = [
            {
                "object": "embedding",
                "index": idx,
                "embedding": make_dummy_embedding(center=0.01 * (idx + 1)),
            }
            for idx in range(len(inputs))
        ]
        return httpx.Response(
            200,
            json={"object": "list", "data": data, "model": body.get("model")},
        )

    orig_async_client = httpx.AsyncClient

    def mock_async_client_factory(*args, **kwargs):
        if "transport" not in kwargs:
            kwargs["transport"] = httpx.MockTransport(mock_proxy_handler)
        return orig_async_client(*args, **kwargs)

    monkeypatch.setattr("app.ingestion.embedder.httpx.AsyncClient", mock_async_client_factory)


# -----------------------------------------------------------------------------
# Unit Tests: search_repository
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_search_repository_returns_rows_ordered_by_similarity():
    repo_a = uuid.uuid4()
    rows = [
        make_row(repo_a, similarity=0.42),
        make_row(repo_a, similarity=0.91),
        make_row(repo_a, similarity=0.67),
    ]
    conn = SearchMockConnection(rows)

    results = await search_repository(
        repo_id=str(repo_a),
        query_vector=make_dummy_embedding(),
        pool=SearchMockPool(conn),
    )

    assert [r["similarity"] for r in results] == [0.91, 0.67, 0.42]
    assert all(r["chunk_text"] for r in results)
    assert all(isinstance(r["similarity"], float) for r in results)
    assert all(r["metadata"]["chunkType"] == "code" for r in results)


@pytest.mark.asyncio
async def test_repo_isolation_search_test():
    """The Repo-Isolation Search Test: exact-match chunk in repo_B never leaks."""
    repo_a = uuid.uuid4()
    repo_b = uuid.uuid4()
    rows = [
        make_row(repo_a, similarity=0.80),
        # Exact vector match to the query, but belongs to another repo
        make_row(repo_b, similarity=1.0, file_path="secret/other_repo.ts"),
        make_row(repo_b, similarity=0.95),
    ]
    conn = SearchMockConnection(rows)

    results = await search_repository(
        repo_id=str(repo_a),
        query_vector=make_dummy_embedding(),
        pool=SearchMockPool(conn),
    )

    assert len(results) == 1
    assert results[0]["similarity"] == pytest.approx(0.80)
    assert "other_repo" not in results[0]["file_path"]

    # Isolation is enforced by the SQL predicate itself
    query_sql, sql_args = conn.executed_queries[0]
    assert "repo_id = $1" in query_sql
    assert sql_args[0] == repo_a


@pytest.mark.asyncio
async def test_chunk_type_filter_forwarded():
    repo_a = uuid.uuid4()
    rows = [
        make_row(repo_a, similarity=0.9, chunk_type="doc", file_path="docs/auth.md"),
        make_row(repo_a, similarity=0.85, chunk_type="code"),
    ]
    conn = SearchMockConnection(rows)

    results = await search_repository(
        repo_id=str(repo_a),
        query_vector=make_dummy_embedding(),
        chunk_type="doc",
        pool=SearchMockPool(conn),
    )

    assert len(results) == 1
    assert results[0]["chunk_type"] == "doc"
    _, sql_args = conn.executed_queries[0]
    assert "doc" in sql_args
    assert "chunk_type = $3::chunk_type" in conn.executed_queries[0][0]


@pytest.mark.asyncio
async def test_invalid_chunk_type_raises_value_error():
    with pytest.raises(ValueError, match="Invalid chunk_type"):
        await search_repository(
            repo_id=str(uuid.uuid4()),
            query_vector=make_dummy_embedding(),
            chunk_type="not_a_type",
            pool=SearchMockPool(SearchMockConnection()),
        )


@pytest.mark.asyncio
async def test_min_similarity_floor_filters_distant_chunks():
    repo_a = uuid.uuid4()
    rows = [
        make_row(repo_a, similarity=0.72),
        make_row(repo_a, similarity=0.10),  # Too distant to be relevant context
    ]
    conn = SearchMockConnection(rows)

    results = await search_repository(
        repo_id=str(repo_a),
        query_vector=make_dummy_embedding(),
        min_similarity=0.5,
        pool=SearchMockPool(conn),
    )

    assert len(results) == 1
    assert results[0]["similarity"] == pytest.approx(0.72)
    query_sql, sql_args = conn.executed_queries[0]
    assert "::float8" in query_sql
    assert 0.5 in sql_args


@pytest.mark.asyncio
async def test_empty_repo_returns_empty_list():
    conn = SearchMockConnection([])

    results = await search_repository(
        repo_id=str(uuid.uuid4()),
        query_vector=make_dummy_embedding(),
        pool=SearchMockPool(conn),
    )

    assert results == []


@pytest.mark.asyncio
async def test_limit_respected_and_vector_passed_as_pgvector_string():
    repo_a = uuid.uuid4()
    rows = [make_row(repo_a, similarity=0.9 - i * 0.05) for i in range(5)]
    conn = SearchMockConnection(rows)

    results = await search_repository(
        repo_id=str(repo_a),
        query_vector=[0.5] * 1536,
        limit=2,
        pool=SearchMockPool(conn),
    )

    assert len(results) == 2
    query_sql, sql_args = conn.executed_queries[0]
    assert "ORDER BY embedding <=> $2::vector" in query_sql
    assert sql_args[1].startswith("[") and sql_args[1].endswith("]")
    assert sql_args[-1] == 2


# -----------------------------------------------------------------------------
# Unit Tests: embed_query
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_embed_query_returns_single_1536_dim_vector(monkeypatch):
    install_mock_litellm(monkeypatch)

    vector = await embed_query("How does authentication work?")

    assert len(vector) == 1536


# -----------------------------------------------------------------------------
# Endpoint Tests: POST /api/internal/repos/{repo_id}/search
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_search_endpoint_happy_path(
    monkeypatch: pytest.MonkeyPatch, internal_auth_header: dict[str, str]
) -> None:
    repo_a = uuid.uuid4()
    conn = SearchMockConnection(
        [
            make_row(repo_a, similarity=0.88, chunk_type="doc", file_path="docs/auth.md"),
            make_row(repo_a, similarity=0.61),
        ]
    )
    install_mock_db(monkeypatch, conn)
    install_mock_litellm(monkeypatch)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        res = await client.post(
            f"/api/internal/repos/{repo_a}/search",
            json={"query": "How does authentication work?", "limit": 10, "chunk_type": "doc"},
            headers=internal_auth_header,
        )

    assert res.status_code == 200, res.text
    data = res.json()
    assert data["repo_id"] == str(repo_a)
    assert data["query"] == "How does authentication work?"
    assert len(data["results"]) == 1
    top = data["results"][0]
    assert top["file_path"] == "docs/auth.md"
    assert top["chunk_type"] == "doc"
    assert top["similarity"] == pytest.approx(0.88)
    assert isinstance(top["metadata"], dict)


@pytest.mark.asyncio
async def test_search_endpoint_authentication():
    repo_id = str(uuid.uuid4())
    payload = {"query": "test"}

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        res_no_auth = await client.post(f"/api/internal/repos/{repo_id}/search", json=payload)
        assert res_no_auth.status_code == 401

        res_invalid_auth = await client.post(
            f"/api/internal/repos/{repo_id}/search",
            json=payload,
            headers={"X-Internal-Secret": "invalid_secret_value"},
        )
        assert res_invalid_auth.status_code == 403


@pytest.mark.asyncio
async def test_search_endpoint_empty_repo_returns_empty_array(
    monkeypatch: pytest.MonkeyPatch, internal_auth_header: dict[str, str]
) -> None:
    install_mock_db(monkeypatch, SearchMockConnection([]))
    install_mock_litellm(monkeypatch)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        res = await client.post(
            f"/api/internal/repos/{uuid.uuid4()}/search",
            json={"query": "anything"},
            headers=internal_auth_header,
        )

    assert res.status_code == 200, res.text
    assert res.json()["results"] == []


@pytest.mark.asyncio
async def test_search_endpoint_proxy_down_returns_503(
    monkeypatch: pytest.MonkeyPatch, internal_auth_header: dict[str, str]
) -> None:
    async def failing_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    orig_async_client = httpx.AsyncClient

    def mock_async_client_factory(*args, **kwargs):
        if "transport" not in kwargs:
            kwargs["transport"] = httpx.MockTransport(failing_handler)
        return orig_async_client(*args, **kwargs)

    monkeypatch.setattr("app.ingestion.embedder.httpx.AsyncClient", mock_async_client_factory)

    # Skip real exponential-backoff sleeps so retries exhaust instantly
    async def instant_sleep(_delay: float):
        pass

    monkeypatch.setattr("app.ingestion.embedder.asyncio.sleep", instant_sleep)
    install_mock_db(monkeypatch, SearchMockConnection())

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        res = await client.post(
            f"/api/internal/repos/{uuid.uuid4()}/search",
            json={"query": "test"},
            headers=internal_auth_header,
        )

    assert res.status_code == 503
    assert "unavailable" in res.json()["detail"].lower()


@pytest.mark.asyncio
async def test_search_endpoint_invalid_chunk_type_returns_400(
    monkeypatch: pytest.MonkeyPatch, internal_auth_header: dict[str, str]
) -> None:
    install_mock_db(monkeypatch, SearchMockConnection())
    install_mock_litellm(monkeypatch)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        res = await client.post(
            f"/api/internal/repos/{uuid.uuid4()}/search",
            json={"query": "test", "chunk_type": "bogus"},
            headers=internal_auth_header,
        )

    assert res.status_code == 400
    assert "Invalid chunk_type" in res.json()["detail"]
