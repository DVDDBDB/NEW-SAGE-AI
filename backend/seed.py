"""Idempotent seeding: super admin, subscription plans, feature registry and
app config. Safe to run on every startup."""
import logging

from config import settings
from db import app_config, features as features_coll, plans as plans_coll, users
from entitlements import DEFAULT_APP_CONFIG, DEFAULT_FEATURES, DEFAULT_PLANS
from models import ROLE_SUPER_ADMIN, User
from security import hash_password

logger = logging.getLogger("sage.seed")


async def seed_super_admin() -> None:
    email = settings.super_admin_email
    existing = await users.find_one({"email": email})
    if existing:
        if existing.get("role") != ROLE_SUPER_ADMIN:
            logger.warning("Seed email exists but is not SUPER_ADMIN: %s", email)
        return
    user = User(
        email=email, password_hash=hash_password(settings.super_admin_password),
        name="Sage Admin", role=ROLE_SUPER_ADMIN, plan_key="pro", consent_accepted=True,
    )
    await users.insert_one(user.to_mongo())
    logger.info("Seeded SUPER_ADMIN %s", email)


async def seed_features() -> None:
    for f in DEFAULT_FEATURES:
        await features_coll.update_one(
            {"_id": f["key"]},
            {"$setOnInsert": {**f, "_id": f["key"]}},
            upsert=True,
        )


async def seed_plans() -> None:
    for p in DEFAULT_PLANS:
        await plans_coll.update_one(
            {"_id": p["key"]},
            {"$setOnInsert": {**p, "_id": p["key"]}},
            upsert=True,
        )


async def seed_app_config() -> None:
    await app_config.update_one(
        {"_id": "singleton"},
        {"$setOnInsert": DEFAULT_APP_CONFIG},
        upsert=True,
    )


async def run_all() -> None:
    await seed_features()
    await seed_plans()
    await seed_app_config()
    await seed_super_admin()
