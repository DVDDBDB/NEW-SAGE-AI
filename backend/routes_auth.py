"""Authentication + profile routes."""
import hashlib
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException

from config import settings
from db import password_resets, users
from models import (
    ForgotBody,
    LoginBody,
    ResetBody,
    SettingsUpdate,
    SignupBody,
    User,
    now_utc,
    user_public,
    DEFAULT_USER_SETTINGS,
)
from security import (
    create_access_token,
    current_user,
    hash_password_async,
    validate_password,
    verify_password_async,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/signup")
async def signup(body: SignupBody):
    email = str(body.email).strip().lower()
    validate_password(body.password)
    if await users.find_one({"email": email}):
        raise HTTPException(409, "Email is already registered")
    user = User(
        email=email, password_hash=await hash_password_async(body.password),
        name=body.name.strip(), consent_accepted=True,
    )
    await users.insert_one(user.to_mongo())
    token = create_access_token(user)
    return {"access_token": token, "token_type": "bearer", "user": user_public(user)}


@router.post("/login")
async def login(body: LoginBody):
    email = str(body.email).strip().lower()
    doc = await users.find_one({"email": email})
    user = User.from_mongo(doc)
    if not user or not await verify_password_async(body.password, user.password_hash):
        raise HTTPException(401, "Incorrect email or password")
    if not user.is_active:
        raise HTTPException(403, "Account is disabled")
    token = create_access_token(user)
    return {"access_token": token, "token_type": "bearer", "user": user_public(user)}


@router.post("/logout", status_code=204)
async def logout(user: User = Depends(current_user)):
    return None


@router.get("/me")
async def me(user: User = Depends(current_user)):
    return user_public(user)


@router.patch("/me")
async def update_me(body: dict, user: User = Depends(current_user)):
    updates = {}
    if "name" in body and isinstance(body["name"], str):
        updates["name"] = body["name"].strip()
    if "phone" in body and isinstance(body["phone"], str):
        updates["phone"] = body["phone"].strip()
    if updates:
        updates["updated_at"] = now_utc()
        await users.update_one({"_id": user.id}, {"$set": updates})
        doc = await users.find_one({"_id": user.id})
        user = User.from_mongo(doc)
    return user_public(user)


@router.patch("/settings")
async def update_settings(body: SettingsUpdate, user: User = Depends(current_user)):
    merged = dict(DEFAULT_USER_SETTINGS)
    merged.update(user.settings or {})
    merged.update(body.settings or {})
    await users.update_one({"_id": user.id}, {"$set": {"settings": merged, "updated_at": now_utc()}})
    user.settings = merged
    return user_public(user)


@router.post("/forgot-password")
async def forgot_password(body: ForgotBody):
    email = str(body.email).strip().lower()
    doc = await users.find_one({"email": email})
    payload = {"message": "If the account exists, reset instructions have been sent."}
    if doc:
        raw = secrets.token_urlsafe(32)
        digest = hashlib.sha256(raw.encode()).hexdigest()
        await password_resets.insert_one({
            "_id": secrets.token_hex(8), "user_id": doc["_id"], "token_hash": digest,
            "expires_at": now_utc() + timedelta(minutes=settings.reset_token_minutes), "used": False,
        })
        # Email delivery is not yet configured, so the token is returned here to
        # keep the reset flow usable. Remove once an email provider is added.
        payload["reset_token"] = raw
    return payload


@router.post("/reset-password")
async def reset_password(body: ResetBody):
    validate_password(body.new_password)
    digest = hashlib.sha256(body.token.encode()).hexdigest()
    record = await password_resets.find_one({"token_hash": digest, "used": False, "expires_at": {"$gt": now_utc()}})
    if not record:
        raise HTTPException(400, "Invalid or expired reset token")
    await users.update_one({"_id": record["user_id"]},
                           {"$set": {"password_hash": await hash_password_async(body.new_password)}})
    await password_resets.update_one({"_id": record["_id"]}, {"$set": {"used": True}})
    return {"message": "Password reset successful"}


@router.get("/export")
async def export_data(user: User = Depends(current_user)):
    from db import documents, events, meetings, notes, projects, reminders, tasks

    async def dump(coll):
        out = []
        async for d in coll.find({"owner_id": user.id, "deleted_at": None}):
            d.pop("_id", None)
            d.pop("owner_id", None)
            out.append(d)
        return out

    return {
        "account": user_public(user),
        "projects": await dump(projects),
        "tasks": await dump(tasks),
        "events": await dump(events),
        "reminders": await dump(reminders),
        "notes": await dump(notes),
        "meetings": await dump(meetings),
        "documents": await dump(documents),
    }


@router.post("/delete-account")
async def delete_account(user: User = Depends(current_user)):
    # Soft delete: deactivate + mark deleted_at so data is never destroyed in place.
    await users.update_one({"_id": user.id}, {"$set": {"is_active": False, "deleted_at": now_utc()}})
    return {"ok": True}
