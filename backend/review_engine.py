"""Turns AI-proposed actions into Review items and, on approval, into real
Tasks/Events/Reminders. Shared by the AI routes and the auto-approval scheduler.
"""
from datetime import datetime, timedelta, timezone
from typing import Optional

from db import events, notes, notifications, projects, reminders, reviews, tasks
from entitlements import get_app_config
from models import (
    Event,
    Note,
    Notification,
    Project,
    Reminder,
    Review,
    Task,
    User,
    now_utc,
    RV_APPROVED,
    RV_NEEDS_ATTENTION,
    RV_PENDING,
)


def parse_dt(value) -> Optional[datetime]:
    if not value:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    try:
        s = str(value).replace("Z", "+00:00")
        dt = datetime.fromisoformat(s)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return None


async def resolve_project(user: User, hint: str) -> Optional[str]:
    if not hint:
        return None
    existing = await projects.find_one({
        "owner_id": user.id, "deleted_at": None,
        "name": {"$regex": f"^{__import__('re').escape(hint)}$", "$options": "i"},
    })
    if existing:
        return existing["_id"]
    if (user.settings or {}).get("auto_create_projects") == "auto":
        proj = Project(owner_id=user.id, name=hint)
        await projects.insert_one(proj.to_mongo())
        return proj.id
    return None


async def _notify(user: User, ntype: str, title: str, body: str = "", data: dict | None = None):
    n = Notification(owner_id=user.id, type=ntype, title=title, body=body, data=data or {})
    await notifications.insert_one(n.to_mongo())


async def _create_entity(user: User, review: Review) -> str:
    p = review.payload
    project_id = review.project_id
    if review.kind == "task":
        t = Task(
            owner_id=user.id, title=p.get("title", "Untitled"), description=p.get("description", ""),
            project_id=project_id, priority=p.get("priority", "medium"),
            due_at=parse_dt(p.get("due_at")), reminder_at=parse_dt(p.get("remind_at")),
            people=p.get("people", []) or [], source=review.source,
        )
        await tasks.insert_one(t.to_mongo())
        return t.id
    if review.kind == "event":
        start = parse_dt(p.get("start_at")) or now_utc()
        e = Event(
            owner_id=user.id, title=p.get("title", "Untitled"), description=p.get("description", ""),
            project_id=project_id, start_at=start, end_at=parse_dt(p.get("end_at")),
            location=p.get("location", ""), participants=p.get("people", []) or [],
            reminder_at=parse_dt(p.get("remind_at")), source=review.source,
        )
        await events.insert_one(e.to_mongo())
        return e.id
    if review.kind == "note":
        n = Note(
            owner_id=user.id, title=p.get("title", "Untitled"),
            body=p.get("description", ""), project_id=project_id,
        )
        await notes.insert_one(n.to_mongo())
        return n.id
    if review.kind == "project":
        proj = Project(owner_id=user.id, name=p.get("title", "Untitled"), description=p.get("description", ""))
        await projects.insert_one(proj.to_mongo())
        return proj.id
    # reminder
    r = Reminder(
        owner_id=user.id, title=p.get("title", "Untitled"), project_id=project_id,
        remind_at=parse_dt(p.get("remind_at")) or parse_dt(p.get("due_at")),
        kind="conditional" if p.get("condition") else "time",
        condition=p.get("condition", ""), source=review.source,
    )
    await reminders.insert_one(r.to_mongo())
    return r.id


async def approve_review(user: User, review: Review, auto: bool = False) -> Review:
    entity_id = await _create_entity(user, review)
    review.status = RV_APPROVED
    review.created_entity_id = entity_id
    review.resolved_at = now_utc()
    review.updated_at = now_utc()
    await reviews.update_one({"_id": review.id}, {"$set": {
        "status": review.status, "created_entity_id": entity_id,
        "resolved_at": review.resolved_at, "updated_at": review.updated_at,
    }})
    await _notify(
        user, "auto_approval" if auto else "review_approved",
        f"{review.kind.title()} {'auto-approved' if auto else 'approved'}",
        review.title, {"review_id": review.id, "entity_id": entity_id, "kind": review.kind},
    )
    return review


async def create_reviews_from_actions(
    user: User, actions: list[dict], source: str, batch_id: str,
) -> list[dict]:
    cfg = await get_app_config()
    threshold = float(cfg.get("ai_confidence_threshold", 0.55))
    review_minutes = int((user.settings or {}).get("review_duration_minutes", cfg.get("default_review_minutes", 120)))
    out: list[dict] = []
    for a in actions:
        kind = a.get("kind", "task")
        if kind not in ("task", "event", "reminder", "note", "project"):
            continue
        project_id = await resolve_project(user, a.get("project_hint", ""))
        confidence = float(a.get("confidence", 0.8) or 0.8)
        reasons = list(a.get("attention_reasons", []) or [])
        needs_attention = bool(a.get("needs_attention")) or confidence < threshold or a.get("confidence_level") == "LOW"
        if needs_attention and not reasons:
            reasons = ["Low confidence — please confirm details"]
        review = Review(
            owner_id=user.id, kind=kind, source=source, payload=a,
            title=a.get("title", "Untitled"), confidence=confidence,
            reasons=reasons, batch_id=batch_id, project_id=project_id,
        )
        if needs_attention:
            review.status = RV_NEEDS_ATTENTION
            review.auto_approve_at = None
        elif review_minutes <= 0:
            await reviews.insert_one(review.to_mongo())
            review = await approve_review(user, review, auto=False)
            out.append(review.model_dump())
            continue
        else:
            review.status = RV_PENDING
            review.auto_approve_at = now_utc() + timedelta(minutes=review_minutes)
        await reviews.insert_one(review.to_mongo())
        if review.status == RV_NEEDS_ATTENTION:
            await _notify(user, "needs_attention", "Needs your attention",
                          review.title, {"review_id": review.id})
        out.append(review.model_dump())
    return out
