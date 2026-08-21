from typing import Any

from pydantic import BaseModel, Field

from app.schemas.chunk import CodeChunk


class EmbedChunksRequest(BaseModel):
    """Request payload for generating and storing vector embeddings for code chunks."""

    commit_sha: str = Field(
        ...,
        min_length=1,
        max_length=40,
        description="Git commit SHA associated with the repository snapshot",
        examples=["4b825dc642cb6eb9a060e54bf8d69288fbee4904"],
    )
    chunks: list[CodeChunk | dict[str, Any]] = Field(
        ...,
        description="List of structured Tree-sitter code chunks or dictionary chunks to embed",
    )
    batch_size: int = Field(
        default=50,
        ge=1,
        le=500,
        description="Number of chunks grouped per LiteLLM proxy embedding batch request",
        examples=[50],
    )
    model: str = Field(
        default="text-embedding-3-small",
        description="LiteLLM proxy model name (must produce 1536-dim vectors)",
        examples=["text-embedding-3-small"],
    )


class EmbedChunksResponse(BaseModel):
    """Response payload summarizing vector embedding generation and database persistence."""

    status: str = Field(
        default="success",
        description="Execution status indicator",
        examples=["success"],
    )
    repo_id: str = Field(
        ...,
        description="Target repository UUID",
        examples=["a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d"],
    )
    repo_commit_sha: str = Field(
        ...,
        description="Commit SHA associated with the stored embeddings",
        examples=["4b825dc642cb6eb9a060e54bf8d69288fbee4904"],
    )
    chunks_received: int = Field(
        ...,
        description="Total chunks provided in the request payload",
        examples=[100],
    )
    chunks_embedded: int = Field(
        ...,
        description="Number of non-empty chunks embedded after sanitization",
        examples=[100],
    )
    embeddings_stored: int = Field(
        ...,
        description="Total vector embedding rows successfully committed to PostgreSQL",
        examples=[100],
    )
    batches_processed: int = Field(
        ...,
        description="Total batches dispatched to LiteLLM proxy",
        examples=[2],
    )
