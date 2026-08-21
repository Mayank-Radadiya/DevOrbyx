import asyncio
import logging
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, status

from app.ingestion.chunker import chunker_instance
from app.schemas.chunk import ChunkDirectoryRequest, ChunkDirectoryResponse
from app.security.internal_auth import verify_internal_api_secret

logger = logging.getLogger("devorbyx.routers.chunk")

router = APIRouter(
    prefix="/api/internal",
    tags=["internal-chunking"],
    dependencies=[Depends(verify_internal_api_secret)],
)


@router.post(
    "/chunk",
    response_model=ChunkDirectoryResponse,
    status_code=status.HTTP_200_OK,
    summary="Parse local repository directory into structured Tree-sitter code chunks",
)
async def chunk_repository_directory_endpoint(
    payload: ChunkDirectoryRequest,
) -> ChunkDirectoryResponse:
    """Traverse cloned repository, filter files, and extract semantic/fallback code chunks."""
    target_path = Path(payload.directory_path).resolve()
    if not target_path.exists() or not target_path.is_dir():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Target directory '{payload.directory_path}' not found.",
        )

    try:
        chunks, metrics = await asyncio.to_thread(
            chunker_instance.chunk_directory,
            directory_path=target_path,
        )
        return ChunkDirectoryResponse(
            chunks=chunks,
            total_chunks=metrics["total_chunks"],
            files_scanned=metrics["files_scanned"],
            files_skipped=metrics["files_skipped"],
            files_chunked=metrics["files_chunked"],
        )
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        logger.exception("Unexpected error during repository chunking: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Internal error during repository chunking: {exc}",
        ) from exc
