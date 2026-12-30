"""Bearer token check for service-to-service calls."""

from __future__ import annotations

import hmac

from fastapi import Header, HTTPException, status

from app.config import get_settings


def require_auth(authorization: str = Header(default="")) -> None:
    """Compare the token with INTERNAL_API_TOKEN in constant time.

    An empty INTERNAL_API_TOKEN switches the check off in development and test
    only. Elsewhere it refuses every request, though the service should already
    have refused to start.
    """
    settings = get_settings()
    expected = settings.internal_api_token.strip()
    if not expected and settings.is_local:
        return
    scheme, _, token = authorization.partition(" ")
    # Bytes, because compare_digest raises on non-ASCII strings.
    matches = hmac.compare_digest(token.strip().encode(), expected.encode())
    if not expected or scheme.lower() != "bearer" or not matches:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            detail="invalid token",
            headers={"WWW-Authenticate": "Bearer"},
        )
