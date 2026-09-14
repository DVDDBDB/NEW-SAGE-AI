"""Background scheduler:
- auto-approves PENDING_REVIEW items once auto_approve_at passes
- expires original files (documents + meeting recordings) 30 days after creation
  unless the user chose Keep saved; warns 3 days before
- sends reminder pushes when a reminder's time passes
Backend-driven (not a frontend timer)."""
import asyncio
import logging
from datetime import timedelta

from db import documents, events, meetings, notifications, reminders, reviews, tasks, users
from models import Notification, Review, User, new_id, now_utc, RV_PENDING
from review_engine import approve_review

logger = logging.getLogger("sage.scheduler")

_task: asyncio.Task | None = None


async def _notify(owner_id: str, ntype: str, title: str, body: str, action_url: str = ""):
    n = Notification(owner_id=owner_id, type=ntype, title=title, body=body,
                     data={"action_url": action_url} if action_url else {})
    await notifications.insert_one(n.to_mongo())
    try:
        from routes_push import send_push
        await send_push([owner_id], {"title": title, "message": body, "action_url": action_url or "/(tabs)/inbox"})
    except Exception:
        pass


async def _auto_approve() -> None:
    async for doc in reviews.find({"status": RV_PENDING, "auto_approve_at": {"$ne": None, "$lte": now_utc()}}):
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


async def _expire_files() -> None:
    now = now_utc()
    soon = now + timedelta(days=3)
    # Warn 3 days before deletion (once)
    for coll, kind in ((documents, "document"), (meetings, "recording")):
        async for d in coll.find({"expires_at": {"$ne": None, "$lte": soon, "$gt": now},
                                  "kept": {"$ne": True}, "file_deleted": {"$ne": True},
                                  "expiry_warned": {"$ne": True}, "deleted_at": None}):
            await coll.update_one({"_id": d["_id"]}, {"$set": {"expiry_warned": True}})
            await _notify(d["owner_id"], "expiry_warning",
                          f"{kind.title()} expiring soon",
                          f"\"{d.get('title', kind)}\" will be auto-deleted in 3 days. Tap Keep saved to retain it.")
    # Delete expired originals (mark file_deleted; keep notes/summaries/transcript)
    for coll, kind in ((documents, "document"), (meetings, "recording")):
        async for d in coll.find({"expires_at": {"$ne": None, "$lte": now},
                                  "kept": {"$ne": True}, "file_deleted": {"$ne": True},
                                  "deleted_at": None}):
            updates = {"file_deleted": True, "updated_at": now}
            if coll is meetings and d.get("retain_transcript") is False:
                updates["transcript"] = ""
                updates["segments"] = []
            await coll.update_one({"_id": d["_id"]}, {"$set": updates})
            await _notify(d["owner_id"], "expiry_deleted",
                          f"{kind.title()} original deleted",
                          f"The original \"{d.get('title', kind)}\" was removed after 30 days. Summaries and tasks are kept.")


async def _remind() -> None:
    now = now_utc()
    async for d in reminders.find({"remind_at": {"$ne": None, "$lte": now}, "done": {"$ne": True},
                                   "reminder_notified": {"$ne": True}, "deleted_at": None}):
        await reminders.update_one({"_id": d["_id"]}, {"$set": {"reminder_notified": True}})
        await _notify(d["owner_id"], "reminder", "Reminder", d.get("title", "You have a reminder"), "/(tabs)/calendar")


async def _overdue_tasks() -> None:
    """Notify once when an incomplete task passes its due time."""
    now = now_utc()
    async for d in tasks.find({"due_at": {"$ne": None, "$lte": now},
                               "status": {"$nin": ["completed", "cancelled"]},
                               "overdue_notified": {"$ne": True}, "deleted_at": None}):
        await tasks.update_one({"_id": d["_id"]}, {"$set": {"overdue_notified": True}})
        await _notify(d["owner_id"], "task_overdue", "Task overdue",
                      f"\"{d.get('title', 'A task')}\" is overdue.", f"/task/{d['_id']}")


async def _event_reminders() -> None:
    """Fire event reminders when reminder_at passes; skip events already finished."""
    now = now_utc()
    async for d in events.find({"reminder_at": {"$ne": None, "$lte": now},
                                "event_reminded": {"$ne": True}, "cancelled": {"$ne": True},
                                "deleted_at": None}):
        await events.update_one({"_id": d["_id"]}, {"$set": {"event_reminded": True}})
        eff_end = d.get("end_at") or d.get("start_at")
        if eff_end and eff_end < now:
            continue  # event already past — don't remind
        await _notify(d["owner_id"], "event_reminder", "Upcoming event",
                      f"\"{d.get('title', 'Event')}\" is coming up.", f"/event/{d['_id']}")


async def _tick() -> None:
    await _auto_approve()
    await _expire_files()
    await _remind()
    await _overdue_tasks()
    await _event_reminders()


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
