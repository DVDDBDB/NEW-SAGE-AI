"""Super Admin routes. All protected by role checks (server-side)."""
from fastapi import APIRouter, Depends, HTTPException

import gemini_service as ai
from db import (
    app_config,
    audit_logs,
    client,
    documents,
    features as features_coll,
    meetings,
    plans as plans_coll,
    projects,
    reviews,
    tasks,
    usage,
    users,
)
from entitlements import get_app_config
from models import AuditLog, ROLE_SUPER_ADMIN, User, now_utc
from security import current_user, require_admin, require_super_admin

router = APIRouter(prefix="/admin", tags=["admin"])


async def _audit(actor: User, action: str, target: str = "", meta: dict | None = None):
    log = AuditLog(actor_id=actor.id, actor_email=actor.email, action=action, target=target, meta=meta or {})
    await audit_logs.insert_one(log.to_mongo())


def _user_row(d: dict) -> dict:
    return {
        "id": d["_id"], "email": d.get("email"), "name": d.get("name", ""), "role": d.get("role"),
        "is_active": d.get("is_active", True), "plan_key": d.get("plan_key", "free"),
        "temp_premium_until": d.get("temp_premium_until"),
        "feature_overrides": d.get("feature_overrides", {}),
        "google_connected": d.get("google_connected", {}), "created_at": d.get("created_at"),
    }


@router.get("/dashboard")
async def dashboard(admin: User = Depends(require_admin)):
    total_users = await users.count_documents({})
    active_users = await users.count_documents({"is_active": True})
    by_plan = {}
    plan_keys = [d["_id"] async for d in plans_coll.find({}, {"_id": 1})] or ["free", "plus", "pro"]
    for key in plan_keys:
        by_plan[key] = await users.count_documents({"plan_key": key})
    paid_users = await users.count_documents({"plan_key": {"$ne": "free"}})
    temp_premium = await users.count_documents({"temp_premium_until": {"$gt": now_utc()}})
    usage_agg = {}
    async for row in usage.aggregate([{"$group": {"_id": "$metric", "total": {"$sum": "$count"}}}]):
        usage_agg[row["_id"]] = row["total"]
    return {
        "users": total_users, "active_users": active_users, "by_plan": by_plan,
        "paid_users": paid_users, "free_users": total_users - paid_users,
        "temp_premium_users": temp_premium,
        "projects": await projects.count_documents({"deleted_at": None}),
        "tasks": await tasks.count_documents({"deleted_at": None}),
        "meetings": await meetings.count_documents({"deleted_at": None}),
        "documents": await documents.count_documents({"deleted_at": None}),
        "pending_reviews": await reviews.count_documents({"status": {"$in": ["PENDING_REVIEW", "NEEDS_ATTENTION"]}}),
        "ai_usage": usage_agg,
    }


@router.get("/users")
async def list_users(admin: User = Depends(require_admin), q: str | None = None):
    query = {}
    if q:
        query["email"] = {"$regex": q, "$options": "i"}
    return [_user_row(d) async for d in users.find(query).sort("created_at", -1).limit(200)]


@router.patch("/users/{user_id}")
async def update_user(user_id: str, body: dict, admin: User = Depends(require_admin)):
    target = await users.find_one({"_id": user_id})
    if not target:
        raise HTTPException(404, "User not found")
    updates: dict = {}
    if "is_active" in body:
        updates["is_active"] = bool(body["is_active"])
    if "plan_key" in body:
        updates["plan_key"] = body["plan_key"]
    if "feature_overrides" in body and isinstance(body["feature_overrides"], dict):
        updates["feature_overrides"] = body["feature_overrides"]
    if "temp_premium_until" in body:
        from review_engine import parse_dt
        updates["temp_premium_until"] = parse_dt(body["temp_premium_until"])
    if "role" in body:
        if admin.role != ROLE_SUPER_ADMIN:
            raise HTTPException(403, "Only a super admin can change roles")
        if body["role"] not in ("USER", "ADMIN", "SUPER_ADMIN"):
            raise HTTPException(400, "Invalid role")
        updates["role"] = body["role"]
    updates["updated_at"] = now_utc()
    await users.update_one({"_id": user_id}, {"$set": updates})
    await _audit(admin, "update_user", user_id, {k: str(v) for k, v in updates.items()})
    return _user_row(await users.find_one({"_id": user_id}))


# ----------------------------- Plans -----------------------------
@router.get("/plans")
async def admin_plans(admin: User = Depends(require_admin)):
    docs = [d async for d in plans_coll.find({}).sort("display_order", 1)]
    for d in docs:
        d["key"] = d.pop("_id")
    return docs


@router.post("/plans")
async def create_plan(body: dict, admin: User = Depends(require_super_admin)):
    key = body.get("key")
    if not key:
        raise HTTPException(400, "key is required")
    if await plans_coll.find_one({"_id": key}):
        raise HTTPException(409, "Plan already exists")
    doc = {"_id": key, "name": body.get("name", key), "description": body.get("description", ""),
           "display_order": body.get("display_order", 99), "recommended": body.get("recommended", False),
           "is_active": body.get("is_active", True), "monthly_price_hint": body.get("monthly_price_hint", ""),
           "annual_price_hint": body.get("annual_price_hint", ""),
           "store_product_monthly": body.get("store_product_monthly", ""),
           "store_product_annual": body.get("store_product_annual", ""),
           "features": body.get("features", {})}
    await plans_coll.insert_one(doc)
    await _audit(admin, "create_plan", key)
    doc["key"] = doc.pop("_id")
    return doc


@router.patch("/plans/{key}")
async def update_plan(key: str, body: dict, admin: User = Depends(require_super_admin)):
    if not await plans_coll.find_one({"_id": key}):
        raise HTTPException(404, "Plan not found")
    allowed = {"name", "description", "display_order", "recommended", "is_active",
               "monthly_price_hint", "annual_price_hint", "store_product_monthly",
               "store_product_annual", "features"}
    updates = {k: v for k, v in body.items() if k in allowed}
    await plans_coll.update_one({"_id": key}, {"$set": updates})
    await _audit(admin, "update_plan", key, {"fields": list(updates.keys())})
    doc = await plans_coll.find_one({"_id": key})
    doc["key"] = doc.pop("_id")
    return doc


# ----------------------------- Features -----------------------------
@router.get("/features")
async def admin_features(admin: User = Depends(require_admin)):
    docs = [d async for d in features_coll.find({})]
    for d in docs:
        d["key"] = d.pop("_id")
    return docs


@router.patch("/features/{key}")
async def update_feature(key: str, body: dict, admin: User = Depends(require_super_admin)):
    if not await features_coll.find_one({"_id": key}):
        raise HTTPException(404, "Feature not found")
    updates = {k: v for k, v in body.items() if k in {"global_enabled", "beta", "name", "category"}}
    await features_coll.update_one({"_id": key}, {"$set": updates})
    await _audit(admin, "update_feature", key, updates)
    doc = await features_coll.find_one({"_id": key})
    doc["key"] = doc.pop("_id")
    return doc


# ----------------------------- AI config -----------------------------
@router.get("/ai-config")
async def get_ai_config(admin: User = Depends(require_admin)):
    cfg = await get_app_config()
    cfg.pop("_id", None)
    cfg["gemini_status"] = await ai.status()  # never exposes the secret
    return cfg


@router.patch("/ai-config")
async def set_ai_config(body: dict, admin: User = Depends(require_super_admin)):
    allowed = {"gemini_model_text", "gemini_model_multimodal", "ai_kill_switch",
               "default_review_minutes", "ai_confidence_threshold", "ai_search_limit_free",
               "transcription_limit_free"}
    updates = {k: v for k, v in body.items() if k in allowed}
    await app_config.update_one({"_id": "singleton"}, {"$set": updates}, upsert=True)
    await _audit(admin, "update_ai_config", "singleton", {"fields": list(updates.keys())})
    cfg = await get_app_config()
    cfg.pop("_id", None)
    cfg["gemini_status"] = await ai.status()
    return cfg


@router.get("/ai-usage")
async def ai_usage(admin: User = Depends(require_admin)):
    by_metric = {}
    async for row in usage.aggregate([{"$group": {"_id": "$metric", "total": {"$sum": "$count"}}}]):
        by_metric[row["_id"]] = row["total"]
    by_period = []
    async for row in usage.aggregate([
        {"$group": {"_id": "$period", "total": {"$sum": "$count"}}}, {"$sort": {"_id": 1}}]):
        by_period.append({"period": row["_id"], "total": row["total"]})
    return {"by_metric": by_metric, "by_period": by_period}


# ----------------------------- System status -----------------------------
@router.get("/system-status")
async def system_status(admin: User = Depends(require_admin)):
    db_ok = True
    try:
        await client.admin.command("ping")
    except Exception:
        db_ok = False
    gem = await ai.status()
    from scheduler import _task
    return {
        "api": "operational",
        "database": "operational" if db_ok else "error",
        "gemini": {"not_configured": "not_configured", "configured": "operational"}.get(gem, gem),
        "google": "not_configured",
        "background_jobs": "operational" if (_task and not _task.done()) else "stopped",
        "notifications": "not_configured",
    }


@router.get("/audit-logs")
async def get_audit_logs(admin: User = Depends(require_admin)):
    docs = [d async for d in audit_logs.find({}).sort("created_at", -1).limit(200)]
    for d in docs:
        d["id"] = d.pop("_id")
    return docs
