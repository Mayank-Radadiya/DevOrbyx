import hmac
import logging
from typing import Annotated

from fastapi import Header, HTTPException, status

from app.core.config import settings

logger = logging.getLogger("devorbyx.security.internal_auth")


async def verify_internal_api_secret(
    x_internal_secret: Annotated[str | None, Header(alias="X-Internal-Secret")] = None,
) -> str:
    """Verify that incoming internal service request includes a valid X-Internal-Secret."""
    if not x_internal_secret:
        logger.warning("Internal API request rejected: missing X-Internal-Secret header")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing required X-Internal-Secret header",
        )

    expected = settings.INTERNAL_API_SECRET.strip()
    if not expected or not hmac.compare_digest(
        x_internal_secret.strip().encode("utf-8"), expected.encode("utf-8")
    ):
        logger.warning("Internal API request rejected: invalid X-Internal-Secret header")
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid X-Internal-Secret header",
        )

    return x_internal_secret
