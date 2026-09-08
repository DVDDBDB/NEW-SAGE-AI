"""Central subscription/entitlement engine. hasFeature + usage limits are the
single source of truth and are enforced server-side before any expensive work.
"""
from datetime import datetime, timezone

from db import app_config, features as features_coll, plans as plans_coll, usage
from models import User, now_utc

# Feature registry (global). global_enabled is the kill switch.
DEFAULT_FEATURES = [
    {"key": "voice_commands", "name": "Voice Commands", "category": "AI", "global_enabled": True, "beta": False},
    {"key": "live_transcription", "name": "Live Transcription", "category": "Voice", "global_enabled": True, "beta": True},
    {"key": "meeting_transcription", "name": "Meeting Transcription", "category": "Voice", "global_enabled": True, "beta": False},
    {"key": "ai_search", "name": "AI Search", "category": "AI", "global_enabled": True, "beta": False},
    {"key": "ai_results", "name": "AI Results", "category": "AI", "global_enabled": True, "beta": False},
    {"key": "document_ai", "name": "Document AI", "category": "AI", "global_enabled": True, "beta": False},
    {"key": "daily_briefing", "name": "Daily Briefing", "category": "AI", "global_enabled": True, "beta": False},
    {"key": "google_calendar", "name": "Google Calendar", "category": "Google", "global_enabled": True, "beta": False},
    {"key": "google_tasks", "name": "Google Tasks", "category": "Google", "global_enabled": True, "beta": False},
    {"key": "google_contacts", "name": "Google Contacts", "category": "Google", "global_enabled": True, "beta": False},
    {"key": "sage_friends", "name": "Sage Friends", "category": "Social", "global_enabled": True, "beta": False},
    {"key": "shared_tasks", "name": "Shared Tasks", "category": "Social", "global_enabled": True, "beta": False},
    {"key": "shared_events", "name": "Shared Events", "category": "Social", "global_enabled": True, "beta": False},
    {"key": "shared_notes", "name": "Shared Notes", "category": "Social", "global_enabled": True, "beta": False},
    {"key": "whatsapp", "name": "WhatsApp", "category": "Messaging", "global_enabled": True, "beta": False},
    {"key": "sms", "name": "SMS", "category": "Messaging", "global_enabled": True, "beta": False},
    {"key": "email", "name": "Email", "category": "Messaging", "global_enabled": True, "beta": False},
    {"key": "music", "name": "Music", "category": "Media", "global_enabled": True, "beta": False},
]

# feature -> metric it consumes (None => not metered)
FEATURE_METRIC = {
    "ai_search": "ai_search_queries",
    "ai_results": "ai_calls",
    "voice_commands": "ai_calls",
    "document_ai": "document_pages",
    "meeting_transcription": "transcription_minutes",
    "live_transcription": "transcription_minutes",
    "daily_briefing": "ai_calls",
}


def _plan(enabled_keys, limits=None):
    limits = limits or {}
    feats = {}
    for f in DEFAULT_FEATURES:
        k = f["key"]
        feats[k] = {"enabled": k in enabled_keys, "limit": limits.get(k)}
    return feats


DEFAULT_PLANS = [
    {
        "key": "free", "name": "Free", "description": "Get started with Sage's core assistant.",
        "display_order": 0, "recommended": False, "is_active": True,
        "monthly_price_hint": "$0", "annual_price_hint": "$0",
        "store_product_monthly": "", "store_product_annual": "",
        "features": _plan(
            {"voice_commands", "ai_search", "ai_results", "document_ai", "meeting_transcription",
             "whatsapp", "sms", "email", "music", "daily_briefing"},
            {"ai_search": 20, "ai_calls": 50, "document_pages": 5, "transcription_minutes": 30},
        ),
    },
    {
        "key": "plus", "name": "Plus", "description": "More AI, sharing and Google sync.",
        "display_order": 1, "recommended": True, "is_active": True,
        "monthly_price_hint": "$7.99", "annual_price_hint": "$69.99",
        "store_product_monthly": "sage_plus_monthly", "store_product_annual": "sage_plus_annual",
        "features": _plan(
            {"voice_commands", "live_transcription", "meeting_transcription", "ai_search", "ai_results",
             "document_ai", "daily_briefing", "google_calendar", "google_tasks", "google_contacts",
             "sage_friends", "shared_tasks", "shared_events", "shared_notes", "whatsapp", "sms", "email", "music"},
            {"ai_search": 300, "ai_calls": 1000, "document_pages": 100, "transcription_minutes": 600},
        ),
    },
    {
        "key": "pro", "name": "Pro", "description": "Unlimited Sage for power users.",
        "display_order": 2, "recommended": False, "is_active": True,
        "monthly_price_hint": "$14.99", "annual_price_hint": "$129.99",
        "store_product_monthly": "sage_pro_monthly", "store_product_annual": "sage_pro_annual",
        "features": _plan({f["key"] for f in DEFAULT_FEATURES}, {}),  # None limit == unlimited
    },
]

DEFAULT_APP_CONFIG = {
    "_id": "singleton",
    "gemini_model_text": "gemini-3.6-flash",
    "gemini_model_multimodal": "gemini-3.6-flash",
    "ai_kill_switch": False,
    "default_review_minutes": 120,
    "ai_confidence_threshold": 0.55,
    "ai_search_limit_free": 20,
    "transcription_limit_free": 30,
}


async def get_app_config() -> dict:
    doc = await app_config.find_one({"_id": "singleton"})
    if not doc:
        return dict(DEFAULT_APP_CONFIG)
    merged = dict(DEFAULT_APP_CONFIG)
    merged.update(doc)
    return merged


async def get_feature(key: str) -> dict | None:
    return await features_coll.find_one({"_id": key})


async def get_plan(key: str) -> dict | None:
    return await plans_coll.find_one({"_id": key})


def _period() -> str:
    d = datetime.now(timezone.utc)
    return f"{d.year}-{d.month:02d}"


def _as_utc(dt):
    """Normalize a possibly TZ-naive datetime (from Mongo) to TZ-aware UTC."""
    if not dt:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def has_feature(user: User, key: str) -> bool:
    """True if the user is entitled to a feature right now."""
    feat = await get_feature(key)
    if feat and not feat.get("global_enabled", True):
        return False
    # explicit per-user override wins
    if key in (user.feature_overrides or {}):
        return bool(user.feature_overrides[key])
    # temporary premium => treat as pro
    plan_key = user.plan_key
    if _as_utc(user.temp_premium_until) and _as_utc(user.temp_premium_until) > now_utc():
        plan_key = "pro"
    plan = await get_plan(plan_key)
    if not plan:
        return False
    entry = (plan.get("features") or {}).get(key)
    return bool(entry and entry.get("enabled"))


async def _limit_for(user: User, key: str):
    plan_key = user.plan_key
    if _as_utc(user.temp_premium_until) and _as_utc(user.temp_premium_until) > now_utc():
        plan_key = "pro"
    plan = await get_plan(plan_key)
    entry = (plan.get("features") or {}).get(key) if plan else None
    return entry.get("limit") if entry else 0


async def usage_count(user: User, metric: str) -> int:
    doc = await usage.find_one({"owner_id": user.id, "period": _period(), "metric": metric})
    return int(doc.get("count", 0)) if doc else 0


async def record_usage(user: User, metric: str, amount: int = 1) -> None:
    if not metric:
        return
    await usage.update_one(
        {"owner_id": user.id, "period": _period(), "metric": metric},
        {"$inc": {"count": amount}, "$setOnInsert": {"owner_id": user.id, "period": _period(), "metric": metric}},
        upsert=True,
    )


class EntitlementError(Exception):
    def __init__(self, code: int, message: str):
        self.code = code
        self.message = message


async def check_and_reserve(user: User, feature_key: str) -> str:
    """Check kill switch, entitlement and quota. Returns the metric consumed
    (caller records usage after success). Raises EntitlementError otherwise."""
    cfg = await get_app_config()
    if cfg.get("ai_kill_switch"):
        raise EntitlementError(503, "AI is temporarily disabled by the administrator.")
    if not await has_feature(user, feature_key):
        raise EntitlementError(403, f"Your plan does not include {feature_key.replace('_', ' ')}. Upgrade to unlock it.")
    metric = FEATURE_METRIC.get(feature_key)
    if metric:
        limit = await _limit_for(user, feature_key)
        if limit is not None:  # None == unlimited
            used = await usage_count(user, metric)
            if used >= limit:
                raise EntitlementError(402, f"You've reached your monthly limit for {feature_key.replace('_', ' ')}. Upgrade for more.")
    return metric or ""


async def entitlement_snapshot(user: User) -> dict:
    plan_key = user.plan_key
    if _as_utc(user.temp_premium_until) and _as_utc(user.temp_premium_until) > now_utc():
        plan_key = "pro"
    plan = await get_plan(plan_key) or {}
    out = {"plan_key": plan_key, "plan_name": plan.get("name", plan_key), "features": {}, "usage": {}}
    for f in DEFAULT_FEATURES:
        k = f["key"]
        out["features"][k] = await has_feature(user, k)
    for metric in ("ai_search_queries", "ai_calls", "document_pages", "transcription_minutes"):
        out["usage"][metric] = await usage_count(user, metric)
    return out
