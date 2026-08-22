import logging

from fastapi import APIRouter, Depends, HTTPException, status

from app.ingestion.embedder import (
    EmbeddingProxyError,
    EmbeddingProxyRateLimitError,
)
from app.retrieval.search import DEFAULT_SEARCH_LIMIT, embed_query, search_repository
from app.schemas.search import SearchRequest, SearchResponse
from app.security.internal_auth import verify_internal_api_secret

logger = logging.getLogger("devorbyx.routers.search")

router = APIRouter(
    prefix="/api/internal/repos",
    tags=["internal-search"],
    dependencies=[Depends(verify_internal_api_secret)],
)


@router.post(
    "/{repo_id}/search",
    response_model=SearchResponse,
    status_code=status.HTTP_200_OK,
    summary="Semantic vector search over a repository's embedded code and doc chunks",
)
async def search_repo_endpoint(
    repo_id: str,
    payload: SearchRequest,
) -> SearchResponse:
    """Embed the natural language query via the LiteLLM proxy and return the top K

    most similar code/doc chunks from the repository's pgvector embeddings table.
    Results are strictly isolated to the requested repo_id.
    """
    try:
        query_vector = await embed_query(payload.query)
        results = await search_repository(
            repo_id=repo_id,
            query_vector=query_vector,
            limit=payload.limit or DEFAULT_SEARCH_LIMIT,
            chunk_type=payload.chunk_type,
            min_similarity=payload.min_similarity,
        )
        return SearchResponse(repo_id=repo_id, query=payload.query, results=results)
    except EmbeddingProxyRateLimitError as exc:
        logger.error("LiteLLM proxy rate limit during search for repo %s: %s", repo_id, exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Embedding service rate limited; search unavailable: {exc}",
        ) from exc
    except EmbeddingProxyError as exc:
        logger.error("LiteLLM proxy error during search for repo %s: %s", repo_id, exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Embedding service unavailable: {exc}",
        ) from exc
    except ValueError as exc:
        logger.warning("Invalid search request for repo %s: %s", repo_id, exc)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        logger.exception("Unexpected error searching repo %s: %s", repo_id, exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Internal error during vector search: {exc}",
        ) from exc
