"""Auth security helpers: bcrypt hashing, JWT, and FastAPI dependencies that
enforce roles server-side by reading the CURRENT database record."""
import asyncio
import secrets
from datetime import timedelta
from typing import Annotated, Optional

import bcrypt
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from config import settings
from db import users
from models import User, now_utc, ROLE_ADMIN, ROLE_SUPER_ADMIN

bearer = HTTPBearer(auto_error=False)


def validate_password(p: str) -> None:
    if len(p.encode("utf-8")) > 72:
        raise HTTPException(400, "Password is too long")
    if len(p) < 8:
        raise HTTPException(400, "Password must be at least 8 characters")


def hash_password(p: str) -> str:
    return bcrypt.hashpw(p.encode(), bcrypt.gensalt(rounds=12)).decode()


async def hash_password_async(p: str) -> str:
    return await asyncio.to_thread(hash_password, p)


def verify_password(p: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(p.encode(), hashed.encode())
    except (ValueError, TypeError):
        return False


async def verify_password_async(p: str, hashed: str) -> bool:
    return await asyncio.to_thread(verify_password, p, hashed)


def create_access_token(user: User) -> str:
    now = now_utc()
    payload = {
        "sub": user.id,
        "email": user.email,
        "role": user.role,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
        "iss": settings.jwt_issuer,
        "aud": settings.jwt_audience,
        "jti": secrets.token_urlsafe(12),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


async def _load_user(token: str) -> User:
    try:
        claims = jwt.decode(
            token, settings.jwt_secret, algorithms=["HS256"],
            issuer=settings.jwt_issuer, audience=settings.jwt_audience,
            options={"require": ["sub", "exp", "iat", "iss", "aud"]},
        )
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired token")
    doc = await users.find_one({"_id": claims["sub"]})
    user = User.from_mongo(doc)
    if not user or not user.is_active:
        raise HTTPException(401, "User is inactive or missing")
    return user


async def current_user(
    credentials: Annotated[Optional[HTTPAuthorizationCredentials], Depends(bearer)],
) -> User:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(401, "Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    return await _load_user(credentials.credentials)


def require_roles(*allowed: str):
    async def dep(user: User = Depends(current_user)) -> User:
        if user.role not in allowed:
            raise HTTPException(403, "Insufficient permissions")
        return user
    return dep


require_admin = require_roles(ROLE_ADMIN, ROLE_SUPER_ADMIN)
require_super_admin = require_roles(ROLE_SUPER_ADMIN)
