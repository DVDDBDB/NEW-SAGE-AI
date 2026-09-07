"""Background scheduler: auto-approves PENDING_REVIEW items once their
auto_approve_at passes. Uses backend scheduling (not a frontend timer)."""
import asyncio
import logging

from db import reviews, users
from models import Review, User, now_utc, RV_PENDING
from review_engine import approve_review

logger = logging.getLogger("sage.scheduler")

_task: asyncio.Task | None = None


async def _tick() -> None:
    cursor = reviews.find({
        "status": RV_PENDING,
        "auto_approve_at": {"$ne": None, "$lte": now_utc()},
    })
    async for doc in cursor:
        review = Review.from_mongo(doc)
        if not review:
            continue
        udoc = await users.find_one({"_id": review.owner_id})
        user = User.from_mongo(udoc)
        if not user:
            continue
        try:
            await approve_review(user, review, auto=True)
        except Exception:
            logger.exception("Auto-approve failed for review %s", review.id)


async def _loop() -> None:
    while True:
        try:
            await _tick()
        except Exception:
            logger.exception("Scheduler tick failed")
        await asyncio.sleep(30)


def start() -> None:
    global _task
    if _task is None or _task.done():
        _task = asyncio.create_task(_loop())
        logger.info("Review auto-approval scheduler started")


def stop() -> None:
    global _task
    if _task:
        _task.cancel()
        _task = None
