import logging

from fastapi import APIRouter, Depends, HTTPException, status

from app.ingestion.embedder import (
    EmbeddingDimensionMismatchError,
    EmbeddingProxyError,
    EmbeddingProxyRateLimitError,
    generate_and_store_embeddings,
)
from app.schemas.embed import EmbedChunksRequest, EmbedChunksResponse
from app.security.internal_auth import verify_internal_api_secret

logger = logging.getLogger("devorbyx.routers.embed")

router = APIRouter(
    prefix="/api/internal/repos",
    tags=["internal-embeddings"],
    dependencies=[Depends(verify_internal_api_secret)],
)


@router.post(
    "/{repo_id}/embed",
    response_model=EmbedChunksResponse,
    status_code=status.HTTP_200_OK,
    summary="Generate vector embeddings for code chunks and store in PostgreSQL",
)
async def embed_chunks_endpoint(
    repo_id: str,
    payload: EmbedChunksRequest,
) -> EmbedChunksResponse:
    """Generate 1536-dimensional vector embeddings for code chunks via LiteLLM proxy

    and persist them into the PostgreSQL pgvector embeddings table within a single transaction.
    """
    try:
        result = await generate_and_store_embeddings(
            repo_id=repo_id,
            commit_sha=payload.commit_sha,
            chunks=payload.chunks,
            batch_size=payload.batch_size,
            model=payload.model,
        )
        return EmbedChunksResponse(**result)
    except EmbeddingDimensionMismatchError as exc:
        logger.error("Embedding dimension mismatch for repo %s: %s", repo_id, exc)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except EmbeddingProxyRateLimitError as exc:
        logger.error("LiteLLM proxy rate limit exceeded for repo %s: %s", repo_id, exc)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
        ) from exc
    except EmbeddingProxyError as exc:
        logger.error("LiteLLM proxy error for repo %s: %s", repo_id, exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        logger.warning("Validation error embedding chunks for repo %s: %s", repo_id, exc)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        logger.exception(
            "Unexpected error generating/storing embeddings for repo %s: %s", repo_id, exc
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Internal error processing embeddings: {exc}",
        ) from exc
