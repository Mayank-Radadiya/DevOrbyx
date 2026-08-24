"""Internal BYOK endpoints (Task 112-114).

The Next.js server calls these (with the shared internal secret) to read/write
tenant provider keys in Vault. Key material never leaves this process except
to Vault itself.
"""

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.secrets import secrets_manager
from app.security.internal_auth import verify_internal_api_secret

logger = logging.getLogger("devorbyx.routers.byok")

PROVIDERS = ("anthropic", "openai")

router = APIRouter(
    prefix="/api/internal/byok",
    tags=["internal-byok"],
    dependencies=[Depends(verify_internal_api_secret)],
)


def _byok_path(org_id: str, provider: str) -> str:
    return f"devorbyx/byok/{org_id}/{provider}"


class ByokWriteRequest(BaseModel):
    api_key: str = Field(min_length=8, max_length=512)


class ByokReadResponse(BaseModel):
    configured: bool
    api_key: str | None = None


@router.get("/{org_id}/{provider}", response_model=ByokReadResponse)
async def read_byok_key(org_id: str, provider: str) -> ByokReadResponse:
    if provider not in PROVIDERS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unsupported provider '{provider}'")
    data = await secrets_manager.get_byok_key(org_id, provider)
    key = data.get("api_key")
    return ByokReadResponse(configured=bool(key), api_key=str(key) if key else None)


@router.put("/{org_id}/{provider}", status_code=status.HTTP_200_OK)
async def write_byok_key(org_id: str, provider: str, payload: ByokWriteRequest) -> dict[str, Any]:
    if provider not in PROVIDERS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unsupported provider '{provider}'")
    ok = await secrets_manager.set_secret_dict(
        _byok_path(org_id, provider), {"api_key": payload.api_key}
    )
    if not ok:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Vault write failed")
    logger.info("BYOK key stored for org=%s provider=%s", org_id, provider)
    return {"success": True}


@router.delete("/{org_id}/{provider}", status_code=status.HTTP_200_OK)
async def delete_byok_key(org_id: str, provider: str) -> dict[str, Any]:
    if provider not in PROVIDERS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unsupported provider '{provider}'")
    ok = await secrets_manager.delete_secret(_byok_path(org_id, provider))
    if not ok:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Vault delete failed")
    logger.info("BYOK key removed for org=%s provider=%s", org_id, provider)
    return {"success": True}


@router.get("/health/vault")
async def byok_vault_health() -> dict[str, Any]:
    health = await secrets_manager.check_health()
    return health
