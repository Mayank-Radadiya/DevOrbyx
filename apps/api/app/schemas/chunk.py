from pydantic import BaseModel, Field


class CodeChunk(BaseModel):
    """Represents a structured, semantic or fallback code chunk extracted from source code."""

    file_path: str = Field(
        ...,
        description="Relative path of the source file from the repository root",
        examples=["src/auth/service.ts"],
    )
    chunk_text: str = Field(
        ...,
        description="Raw source text of the extracted function, class, method, or fallback block",
    )
    entity_name: str | None = Field(
        default=None,
        description="Name of the semantic entity (function, class, method) or None for fallback",
        examples=["AuthService", "loginUser", None],
    )
    start_line: int = Field(
        ...,
        description="1-indexed starting line number within the source file",
        examples=[1],
    )
    end_line: int = Field(
        ...,
        description="1-indexed ending line number within the source file",
        examples=[45],
    )
    chunk_type: str = Field(
        default="code",
        description="Semantic category of the chunk: 'class', 'function', 'method', or 'fallback'",
        examples=["function", "class", "method", "fallback"],
    )
    language: str | None = Field(
        default=None,
        description="Identified programming or markup language",
        examples=["python", "typescript", "javascript", "tsx"],
    )


class ChunkDirectoryRequest(BaseModel):
    """Request payload for chunking a local directory."""

    directory_path: str = Field(
        ...,
        description="Absolute path to the repository directory to traverse and chunk",
        examples=["/tmp/devorbit/clones/repo-123_abc"],
    )


class ChunkDirectoryResponse(BaseModel):
    """Response payload containing all extracted code chunks and scanning metrics."""

    chunks: list[CodeChunk] = Field(
        default_factory=list,
        description="List of extracted structured code chunks",
    )
    total_chunks: int = Field(
        ...,
        description="Total number of chunks produced across all files",
    )
    files_scanned: int = Field(
        ...,
        description="Total number of files encountered during directory traversal",
    )
    files_skipped: int = Field(
        ...,
        description="Total number of files skipped due to ignore rules or binary/minified filters",
    )
    files_chunked: int = Field(
        ...,
        description="Total number of files successfully parsed and chunked",
    )
