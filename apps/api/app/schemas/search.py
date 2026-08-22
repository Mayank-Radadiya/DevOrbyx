from typing import Any

from pydantic import BaseModel, Field


class SearchRequest(BaseModel):
    """Request payload for semantic vector search within a single repository."""

    query: str = Field(
        ...,
        min_length=1,
        description="Natural language search query to embed and match against repository chunks",
        examples=["How does authentication work?"],
    )
    limit: int = Field(
        default=10,
        ge=1,
        le=100,
        description="Maximum number of matching chunks to return",
        examples=[10],
    )
    chunk_type: str | None = Field(
        default=None,
        description="Optional filter restricting results to a single chunk type",
        examples=["doc"],
    )
    min_similarity: float | None = Field(
        default=None,
        ge=0.0,
        le=1.0,
        description="Optional cosine similarity floor; results below it are discarded",
        examples=[0.3],
    )


class SearchResultItem(BaseModel):
    """A single retrieved chunk with its computed similarity score."""

    id: str = Field(
        ...,
        description="Embedding row UUID",
        examples=["a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d"],
    )
    chunk_type: str = Field(
        ...,
        description="Chunk type (code, doc, issue, pr, commit)",
        examples=["code"],
    )
    file_path: str | None = Field(
        default=None,
        description="Repository-relative path of the source file",
        examples=["src/auth/login.ts"],
    )
    chunk_text: str = Field(
        ...,
        description="Raw text content of the matched chunk",
        examples=["export function verifyToken(token: string) {...}"],
    )
    metadata: dict[str, Any] | None = Field(
        default=None,
        description="Structured metadata captured at ingestion time",
    )
    similarity: float = Field(
        ...,
        description="Cosine similarity between the query vector and this chunk (1 - distance)",
        examples=[0.87],
    )


class SearchResponse(BaseModel):
    """Response payload containing the top K matching chunks sorted by relevance."""

    repo_id: str = Field(
        ...,
        description="Repository UUID the search was scoped to",
        examples=["a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d"],
    )
    query: str = Field(
        ...,
        description="Original natural language query",
        examples=["How does authentication work?"],
    )
    results: list[SearchResultItem] = Field(
        default_factory=list,
        description="Matching chunks ordered by descending similarity",
    )
