import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException, status

from app.schemas.repos import (
    RepoCleanupRequest,
    RepoCleanupResponse,
    RepoCloneRequest,
    RepoCloneResponse,
)
from app.security.internal_auth import verify_internal_api_secret
from app.services.repo_cloner import (
    InvalidClonePathError,
    RepoCloneExecutionError,
    RepoCloneTimeoutError,
    cleanup_clone,
    clone_repository,
    mask_git_credentials,
)

logger = logging.getLogger("devorbyx.routers.repos")

router = APIRouter(
    prefix="/api/internal/repos",
    tags=["internal-repos"],
    dependencies=[Depends(verify_internal_api_secret)],
)


@router.post(
    "/{repo_id}/clone",
    response_model=RepoCloneResponse,
    status_code=status.HTTP_200_OK,
    summary="Shallow clone GitHub repository to local isolated disk directory",
)
async def clone_repository_endpoint(
    repo_id: str,
    payload: RepoCloneRequest,
) -> RepoCloneResponse:
    """Execute a secure shallow git clone of the target repository for Tree-sitter chunking."""
    try:
        clone_path = await asyncio.to_thread(
            clone_repository,
            repo_id=repo_id,
            repo_full_name=payload.repo_full_name,
            branch=payload.branch,
            installation_token=payload.installation_token,
        )
        return RepoCloneResponse(clone_path=clone_path)
    except RepoCloneTimeoutError as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=str(exc),
        ) from exc
    except (RepoCloneExecutionError, InvalidClonePathError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        masked_detail = mask_git_credentials(str(exc), token=payload.installation_token)
        logger.exception("Unhandled error during repository clone: %s", masked_detail)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Internal error during clone: {masked_detail}",
        ) from exc


@router.delete(
    "/{repo_id}/clone",
    response_model=RepoCleanupResponse,
    status_code=status.HTTP_200_OK,
    summary="Clean up shallow-cloned repository directory from disk",
)
async def cleanup_repository_endpoint(
    repo_id: str,
    payload: RepoCleanupRequest,
) -> RepoCleanupResponse:
    """Safely wipe the cloned repository source code from disk after chunking/embedding."""
    try:
        deleted_path = await asyncio.to_thread(
            cleanup_clone,
            repo_id=repo_id,
            clone_path=payload.clone_path,
        )
        return RepoCleanupResponse(status="deleted", clone_path=deleted_path)
    except InvalidClonePathError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        logger.exception("Unhandled error during clone cleanup: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Internal error during clone cleanup: {exc}",
        ) from exc
