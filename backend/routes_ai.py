"""AI orchestration routes: action planner, review triage, AI search, briefing,
meetings, documents, note actions, message composing, suggestions."""
import base64
import os
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

import gemini_service as ai
import storage as objstore
from db import (
    documents,
    events,
    meetings,
    notes,
    notifications,
    reminders,
    reviews,
    suggestions,
    tasks,
)
from entitlements import (
    EntitlementError,
    check_and_reserve,
    entitlement_snapshot,
    record_usage,
)
from models import (
    Document,
    Meeting,
    Note,
    Review,
    Task,
    User,
    new_id,
    now_utc,
    RV_APPROVED,
    RV_NEEDS_ATTENTION,
    RV_PENDING,
    RV_REJECTED,
)
from review_engine import approve_review, create_reviews_from_actions, parse_dt
from security import current_user, _load_user, bearer
from fastapi.security import HTTPAuthorizationCredentials
from typing import Optional, Annotated

router = APIRouter(tags=["ai"])


def _ai_error(e: Exception) -> HTTPException:
    if isinstance(e, ai.AIConfigError):
        return HTTPException(503, "AI is not configured. Add a Gemini API key in Admin → Gemini to enable this.")
    if isinstance(e, EntitlementError):
        return HTTPException(e.code, e.message)
    if isinstance(e, ai.AICallError):
        msg = str(e)
        if "429" in msg or "RESOURCE_EXHAUSTED" in msg or "RateLimit" in msg or "quota" in msg.lower():
            return HTTPException(429, "Sage AI is rate-limited on your current Gemini plan. Please wait a moment and try again.")
        return HTTPException(502, f"Sage AI could not complete this request. {e}")
    return HTTPException(500, str(e))


def _clean(doc: dict) -> dict:
    doc = dict(doc)
    doc["id"] = doc.pop("_id", doc.get("id"))
    doc.pop("owner_id", None)
    return doc


@router.get("/ai/status")
async def ai_status(user: User = Depends(current_user)):
    return {"status": await ai.status()}


@router.post("/ai/transcribe")
async def transcribe(body: dict, user: User = Depends(current_user)):
    audio_b64 = body.get("audio_base64")
    if not audio_b64:
        raise HTTPException(400, "audio_base64 is required")
    duration = int(body.get("duration_seconds", 0) or 0)
    minutes = max(1, round(duration / 60)) if duration else 1
    try:
        metric = await check_and_reserve(user, "voice_commands")
        data = await ai.transcribe_audio(audio_b64, body.get("mime_type", "audio/m4a"),
                                         body.get("language", "auto"))
    except Exception as e:
        raise _ai_error(e)
    await record_usage(user, metric or "transcription_minutes", minutes)
    return data


@router.get("/ai/entitlements")
async def my_entitlements(user: User = Depends(current_user)):
    return await entitlement_snapshot(user)


# ----------------------------- Action planner -----------------------------
@router.post("/ai/plan")
async def plan(body: dict, user: User = Depends(current_user)):
    text = (body.get("text") or "").strip()
    if not text:
        raise HTTPException(400, "text is required")
    context = body.get("now") or now_utc().isoformat()
    try:
        metric = await check_and_reserve(user, "voice_commands")
        result = await ai.plan_actions(text, context)
    except Exception as e:
        raise _ai_error(e)
    if metric:
        await record_usage(user, metric)

    persisted: list[dict] = []
    immediate: list[dict] = []
    for a in result.get("actions", []) or []:
        intent = a.get("intent", "")
        if intent in ("create_task", "create_event", "create_reminder", "create_note", "create_project"):
            a["kind"] = intent.replace("create_", "")
            persisted.append(a)
        elif intent == "complete_task":
            done_title = await _complete_task_by_title(user, a.get("title") or a.get("query") or "")
            immediate.append({"id": new_id(), "intent": "complete_task",
                              "title": done_title or a.get("title", ""), "done": bool(done_title)})
        else:
            immediate.append({"id": new_id(), **a})

    batch_id = new_id()
    created = await create_reviews_from_actions(user, persisted, body.get("source", "voice"), batch_id)
    return {"summary": result.get("summary", ""), "batch_id": batch_id, "reviews": created, "actions": immediate}


async def _complete_task_by_title(user: User, title: str) -> str | None:
    title = (title or "").strip()
    if not title:
        return None
    import re as _re
    doc = await tasks.find_one({
        "owner_id": user.id, "deleted_at": None, "status": {"$ne": "completed"},
        "title": {"$regex": _re.escape(title), "$options": "i"},
    })
    if not doc:
        return None
    await tasks.update_one({"_id": doc["_id"]}, {"$set": {"status": "completed", "completed_at": now_utc(), "updated_at": now_utc()}})
    return doc.get("title")


# ----------------------------- Reviews -----------------------------
@router.get("/reviews")
async def list_reviews(user: User = Depends(current_user), status: str | None = None):
    q = {"owner_id": user.id, "deleted_at": None}
    if status == "pending":
        q["status"] = {"$in": [RV_PENDING, RV_NEEDS_ATTENTION]}
    elif status:
        q["status"] = status.upper()
    return [_clean(d) async for d in reviews.find(q).sort("created_at", -1)]


async def _get_review(user: User, review_id: str) -> Review:
    doc = await reviews.find_one({"_id": review_id, "owner_id": user.id})
    review = Review.from_mongo(doc)
    if not review:
        raise HTTPException(404, "Review not found")
    return review


@router.get("/reviews/{review_id}")
async def get_review(review_id: str, user: User = Depends(current_user)):
    review = await _get_review(user, review_id)
    return _clean(review.to_mongo())


@router.post("/reviews/{review_id}/approve")
async def approve(review_id: str, body: dict | None = None, user: User = Depends(current_user)):
    review = await _get_review(user, review_id)
    if review.status == RV_APPROVED:
        return _clean(review.to_mongo())
    if body:  # allow inline edits before approval
        review.payload.update({k: v for k, v in body.items() if k in
                               {"title", "description", "priority", "location", "people",
                                "due_at", "start_at", "end_at", "remind_at", "condition"}})
        review.title = review.payload.get("title", review.title)
        if body.get("kind") in ("task", "event", "reminder", "note", "project"):
            review.kind = body["kind"]
        if "project_id" in body:
            review.project_id = body["project_id"] or None
    review = await approve_review(user, review)
    return _clean(review.to_mongo())


@router.post("/reviews/{review_id}/reject")
async def reject(review_id: str, user: User = Depends(current_user)):
    review = await _get_review(user, review_id)
    await reviews.update_one({"_id": review_id}, {"$set": {
        "status": RV_REJECTED, "resolved_at": now_utc(), "updated_at": now_utc()}})
    review.status = RV_REJECTED
    return _clean(review.to_mongo())


@router.post("/reviews/approve-batch")
async def approve_batch(body: dict, user: User = Depends(current_user)):
    batch_id = body.get("batch_id")
    ids = body.get("ids")
    q = {"owner_id": user.id, "status": {"$in": [RV_PENDING, RV_NEEDS_ATTENTION]}}
    if ids:
        q["_id"] = {"$in": ids}
    elif batch_id:
        q["batch_id"] = batch_id
    else:
        raise HTTPException(400, "batch_id or ids required")
    approved = []
    async for doc in reviews.find(q):
        review = Review.from_mongo(doc)
        review = await approve_review(user, review)
        approved.append(review.id)
    return {"approved": approved}


# ----------------------------- AI Search -----------------------------
@router.post("/ai/search")
async def search(body: dict, user: User = Depends(current_user)):
    query = (body.get("query") or "").strip()
    if not query:
        raise HTTPException(400, "query is required")
    try:
        metric = await check_and_reserve(user, "ai_search")
    except Exception as e:
        raise _ai_error(e)
    ctx: list[dict] = []
    scope = {"owner_id": user.id, "deleted_at": None}
    async for d in tasks.find(scope).limit(80):
        ctx.append({"type": "task", "id": d["_id"], "title": d.get("title"),
                    "status": d.get("status"), "due_at": str(d.get("due_at")), "people": d.get("people")})
    async for d in events.find(scope).limit(60):
        ctx.append({"type": "event", "id": d["_id"], "title": d.get("title"),
                    "start_at": str(d.get("start_at")), "location": d.get("location")})
    async for d in reminders.find(scope).limit(40):
        ctx.append({"type": "reminder", "id": d["_id"], "title": d.get("title"), "remind_at": str(d.get("remind_at"))})
    async for d in notes.find(scope).limit(40):
        ctx.append({"type": "note", "id": d["_id"], "title": d.get("title"), "body": (d.get("body") or "")[:400]})
    async for d in meetings.find(scope).limit(20):
        ctx.append({"type": "meeting", "id": d["_id"], "title": d.get("title"),
                    "summary": d.get("summary_short", "")})
    async for d in documents.find(scope).limit(30):
        ctx.append({"type": "document", "id": d["_id"], "title": d.get("title"),
                    "doc_type": d.get("doc_type"), "text": (d.get("text") or "")[:400]})
    try:
        result = await ai.ai_search(query, ctx)
    except Exception as e:
        raise _ai_error(e)
    if metric:
        await record_usage(user, metric)
    return result


# ----------------------------- Daily Briefing -----------------------------
_BILL_KW = ("bill", "payment", " pay ", "invoice", "recharge", "emi", "rent",
            "subscription", "premium", "fees", "fee", "installment", "₹", "$", "rs ")


def _overdue_by(due, now) -> str:
    mins = int((now - due).total_seconds() // 60)
    if mins < 60:
        return f"{max(mins, 1)} min"
    if mins < 1440:
        return f"{mins // 60} hour" + ("s" if mins // 60 != 1 else "")
    days = mins // 1440
    return f"{days} day" + ("s" if days != 1 else "")


@router.get("/ai/briefing")
async def briefing(offset: int = 0, user: User = Depends(current_user)):
    try:
        metric = await check_and_reserve(user, "daily_briefing")
    except Exception as e:
        raise _ai_error(e)

    now = now_utc()
    local_now = now + timedelta(minutes=offset)
    day = local_now.date()
    start = datetime(day.year, day.month, day.day, tzinfo=timezone.utc) - timedelta(minutes=offset)
    end = start + timedelta(days=1)
    scope = {"owner_id": user.id, "deleted_at": None}

    def loc(dt):
        return (dt + timedelta(minutes=offset)).strftime("%I:%M %p").lstrip("0") if dt else ""

    todays_events, payments = [], []
    async for d in events.find({**scope, "cancelled": {"$ne": True},
                                "start_at": {"$gte": start, "$lt": end}}).sort("start_at", 1):
        todays_events.append({"title": d.get("title"), "start": loc(d.get("start_at")),
                              "location": d.get("location") or ""})

    tasks_due = []
    async for d in tasks.find({**scope, "status": {"$nin": ["completed", "cancelled"]},
                               "due_at": {"$gte": now, "$lt": end}}).sort("due_at", 1):
        tasks_due.append({"title": d.get("title"), "priority": d.get("priority"), "due": loc(d.get("due_at"))})
        if any(k in (d.get("title") or "").lower() for k in _BILL_KW):
            payments.append({"title": d.get("title"), "due": "Today", "overdue": False})

    overdue = []
    async for d in tasks.find({**scope, "status": {"$nin": ["completed", "cancelled"]},
                               "due_at": {"$ne": None, "$lt": now}}).sort("due_at", 1):
        overdue.append({"title": d.get("title"), "priority": d.get("priority"),
                        "overdue_by": _overdue_by(d.get("due_at"), now)})
        if any(k in (d.get("title") or "").lower() for k in _BILL_KW):
            payments.append({"title": d.get("title"), "due": f"Overdue by {_overdue_by(d.get('due_at'), now)}", "overdue": True})

    reminders_today = []
    async for d in reminders.find({**scope, "done": {"$ne": True},
                                   "remind_at": {"$gte": start, "$lt": end}}).sort("remind_at", 1):
        reminders_today.append({"title": d.get("title"), "at": loc(d.get("remind_at"))})
        if any(k in (d.get("title") or "").lower() for k in _BILL_KW):
            payments.append({"title": d.get("title"), "due": "Today", "overdue": False})

    shared = []
    async for d in tasks.find({**scope, "source": "shared", "status": {"$nin": ["completed", "cancelled"]},
                               "due_at": {"$gte": start, "$lt": end}}):
        shared.append({"type": "task", "title": d.get("title")})
    async for d in events.find({**scope, "source": "shared", "start_at": {"$gte": start, "$lt": end}}):
        shared.append({"type": "event", "title": d.get("title")})

    pending = await reviews.count_documents({**scope, "status": {"$in": [RV_PENDING, RV_NEEDS_ATTENTION]}})

    has_anything = bool(todays_events or tasks_due or overdue or reminders_today or payments or shared or pending)
    context = {
        "date": day.isoformat(),
        "greeting_name": user.name or "",
        "events": todays_events,
        "tasks_due": tasks_due,
        "overdue": overdue,
        "reminders": reminders_today,
        "payments": payments,
        "shared": shared,
        "pending_reviews": pending,
        "counts": {"events": len(todays_events), "tasks_due": len(tasks_due), "overdue": len(overdue)},
    }
    if not has_anything:
        return {"briefing": "You have no scheduled tasks or events for today.", "context": context}

    try:
        text = await ai.daily_briefing(context)
    except Exception as e:
        raise _ai_error(e)
    if metric:
        await record_usage(user, metric)
    return {"briefing": text, "context": context}


# ----------------------------- Note actions -----------------------------
@router.post("/ai/note-actions")
async def note_actions(body: dict, user: User = Depends(current_user)):
    note_id = body.get("note_id")
    mode = body.get("mode", "summary")  # summary | rewrite | extract
    doc = await notes.find_one({"_id": note_id, "owner_id": user.id, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Note not found")
    try:
        metric = await check_and_reserve(user, "ai_results")
        result = await ai.note_action(mode, doc.get("body", ""), now_utc().isoformat())
    except Exception as e:
        raise _ai_error(e)
    if metric:
        await record_usage(user, metric)
    if mode == "summary" and result.get("summary"):
        await notes.update_one({"_id": note_id}, {"$set": {"ai_summary": result["summary"]}})
    if mode == "extract":
        actions = []
        for t in result.get("tasks", []):
            actions.append({"kind": "task", "title": t.get("title"), "due_at": t.get("due_at"), "confidence": 0.9})
        for e in result.get("events", []):
            actions.append({"kind": "event", "title": e.get("title"), "start_at": e.get("start_at"), "confidence": 0.9})
        for r in result.get("reminders", []):
            actions.append({"kind": "reminder", "title": r.get("title"), "remind_at": r.get("remind_at"), "confidence": 0.9})
        batch_id = new_id()
        created = await create_reviews_from_actions(user, actions, "ai", batch_id)
        result["reviews"] = created
        result["batch_id"] = batch_id
    return result


# ----------------------------- Compose message -----------------------------
@router.post("/ai/compose")
async def compose(body: dict, user: User = Depends(current_user)):
    kind = body.get("kind", "whatsapp")  # whatsapp | sms | email
    feature = {"whatsapp": "whatsapp", "sms": "sms", "email": "email"}.get(kind, "email")
    try:
        metric = await check_and_reserve(user, feature)
        result = await ai.compose_message(kind, body.get("recipient", ""), body.get("intent", ""), body.get("tone", "friendly"))
    except Exception as e:
        raise _ai_error(e)
    if metric:
        await record_usage(user, metric)
    return result


# ----------------------------- Smart Reminders -----------------------------
@router.post("/ai/suggest-reminder")
async def suggest_reminder(body: dict, user: User = Depends(current_user)):
    title = (body.get("title") or "").strip()
    deadline = body.get("deadline") or body.get("due_at") or body.get("start_at")
    if not deadline:
        raise HTTPException(400, "deadline is required")
    kind = body.get("kind", "task")
    try:
        metric = await check_and_reserve(user, "ai_results")
        result = await ai.suggest_reminders(title or "this item", str(deadline), now_utc().isoformat(), kind)
    except Exception as e:
        raise _ai_error(e)
    if metric:
        await record_usage(user, metric)
    # keep only valid, future, pre-deadline suggestions
    dl = parse_dt(deadline)
    now = now_utc()
    clean = []
    for s in result.get("suggestions", []) or []:
        when = parse_dt(s.get("remind_at"))
        if not when or when <= now:
            continue
        if dl and when > dl:
            continue
        clean.append({"remind_at": when.isoformat(), "label": s.get("label", ""), "reason": s.get("reason", "")})
    return {"suggestions": clean[:3]}
@router.get("/meetings")
async def list_meetings(user: User = Depends(current_user)):
    return [_clean(d) async for d in meetings.find({"owner_id": user.id, "deleted_at": None}).sort("created_at", -1)]


@router.post("/meetings")
async def create_meeting(body: dict, user: User = Depends(current_user)):
    m = Meeting(owner_id=user.id, title=body.get("title", "Untitled Meeting"),
                project_id=body.get("project_id"), language=body.get("language", "auto"))
    await meetings.insert_one(m.to_mongo())
    return _clean(m.to_mongo())


@router.get("/meetings/{item_id}")
async def get_meeting(item_id: str, user: User = Depends(current_user)):
    doc = await meetings.find_one({"_id": item_id, "owner_id": user.id, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Not found")
    return _clean(doc)


@router.patch("/meetings/{item_id}")
async def update_meeting(item_id: str, body: dict, user: User = Depends(current_user)):
    doc = await meetings.find_one({"_id": item_id, "owner_id": user.id, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Not found")
    from revisions import record_revision
    await record_revision("meetings", item_id, user.id, doc)
    allowed = {"title", "project_id", "segments", "bookmarks", "duration_seconds",
               "summary_short", "summary_detailed", "decisions", "key_points",
               "questions", "risks", "action_items", "retain_transcript"}
    updates = {k: v for k, v in body.items() if k in allowed}
    updates["updated_at"] = now_utc()
    await meetings.update_one({"_id": item_id}, {"$set": updates})
    return _clean(await meetings.find_one({"_id": item_id}))


@router.post("/meetings/{item_id}/keep")
async def keep_meeting(item_id: str, body: dict, user: User = Depends(current_user)):
    doc = await meetings.find_one({"_id": item_id, "owner_id": user.id, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Not found")
    kept = bool(body.get("kept", True))
    await meetings.update_one({"_id": item_id}, {"$set": {"kept": kept, "updated_at": now_utc()}})
    return {"ok": True, "kept": kept}


@router.get("/meetings/{item_id}/audio")
async def meeting_audio(item_id: str, token: str | None = Query(None),
                        credentials: Annotated[Optional[HTTPAuthorizationCredentials], Depends(bearer)] = None):
    jwt_token = token or (credentials.credentials if credentials else None)
    if not jwt_token:
        raise HTTPException(401, "Not authenticated")
    user = await _load_user(jwt_token)
    doc = await meetings.find_one({"_id": item_id, "owner_id": user.id, "deleted_at": None})
    if not doc or not doc.get("audio_path"):
        raise HTTPException(404, "Recording not found")
    if doc.get("file_deleted"):
        raise HTTPException(410, "The recording was deleted after its 30-day retention period.")
    try:
        content, ctype = await run_in_threadpool(objstore.get_object, doc["audio_path"])
    except objstore.StorageError as e:
        raise HTTPException(e.code, str(e))
    return Response(content=content, media_type=ctype or doc.get("audio_mime", "audio/m4a"))


@router.delete("/meetings/{item_id}")
async def delete_meeting(item_id: str, user: User = Depends(current_user)):
    await meetings.update_one({"_id": item_id, "owner_id": user.id}, {"$set": {"deleted_at": now_utc()}})
    return {"ok": True}


@router.post("/meetings/{item_id}/create-followups")
async def meeting_followups(item_id: str, user: User = Depends(current_user)):
    doc = await meetings.find_one({"_id": item_id, "owner_id": user.id, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Not found")
    created = 0
    for a in doc.get("action_items", []) or []:
        title = (a.get("title") or "").strip()
        if not title:
            continue
        # Idempotent: skip if this meeting already produced a task with this title.
        exists = await tasks.find_one({
            "owner_id": user.id, "deleted_at": None, "source": "meeting",
            "title": title, "project_id": doc.get("project_id"),
        })
        if exists:
            continue
        t = Task(
            owner_id=user.id, title=title, project_id=doc.get("project_id"),
            due_at=parse_dt(a.get("due_at")),
            people=[a["assignee"]] if a.get("assignee") else [],
            description=f"From meeting: {doc.get('title', '')}", source="meeting",
        )
        await tasks.insert_one(t.to_mongo())
        created += 1
    return {"created": created}


@router.post("/meetings/{item_id}/transcribe")
async def transcribe_meeting(item_id: str, body: dict, user: User = Depends(current_user)):
    doc = await meetings.find_one({"_id": item_id, "owner_id": user.id, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Not found")
    audio_b64 = body.get("audio_base64")
    duration = int(body.get("duration_seconds", 0) or 0)
    minutes = max(1, round(duration / 60)) if duration else 1
    await meetings.update_one({"_id": item_id}, {"$set": {"status": "processing", "duration_seconds": duration}})
    try:
        metric = await check_and_reserve(user, "meeting_transcription")
        if body.get("transcript"):
            tdata = {"transcript": body["transcript"], "segments": body.get("segments", [])}
        elif audio_b64:
            tdata = await ai.transcribe_audio(audio_b64, body.get("mime_type", "audio/m4a"),
                                              doc.get("language", "auto"))
        else:
            raise HTTPException(400, "audio_base64 or transcript required")
        summary = await ai.summarize_meeting(tdata.get("transcript", ""))
    except HTTPException:
        await meetings.update_one({"_id": item_id}, {"$set": {"status": "failed"}})
        raise
    except Exception as e:
        await meetings.update_one({"_id": item_id}, {"$set": {"status": "failed"}})
        raise _ai_error(e)
    await record_usage(user, metric or "transcription_minutes", minutes)
    updates = {
        "status": "ready", "transcript": tdata.get("transcript", ""), "segments": tdata.get("segments", []),
        "summary_short": summary.get("summary_short", ""), "summary_detailed": summary.get("summary_detailed", ""),
        "decisions": summary.get("decisions", []), "key_points": summary.get("key_points", []),
        "questions": summary.get("questions", []), "risks": summary.get("risks", []),
        "action_items": summary.get("action_items", []), "updated_at": now_utc(),
    }
    # Persist the original recording (Object Storage) with a 30-day retention window.
    if audio_b64 and objstore.is_configured():
        try:
            raw = base64.b64decode(audio_b64)
            mime = body.get("mime_type", "audio/m4a")
            ext = "m4a" if "m4a" in mime or "mp4" in mime else (mime.split("/")[-1] or "m4a")
            apath = f"{objstore.APP_NAME}/meetings/{user.id}/{new_id()}.{ext}"
            await run_in_threadpool(objstore.put_object, apath, raw, mime)
            updates.update({"audio_path": apath, "audio_mime": mime, "expires_at": now_utc() + timedelta(days=30)})
        except Exception:
            pass
    await meetings.update_one({"_id": item_id}, {"$set": updates})
    actions = []
    for t in summary.get("suggested_tasks", []):
        actions.append({"kind": "task", "title": t.get("title"), "due_at": t.get("due_at"),
                        "project_hint": doc.get("title", ""), "confidence": 0.85})
    for e in summary.get("suggested_events", []):
        actions.append({"kind": "event", "title": e.get("title"), "start_at": e.get("start_at"),
                        "project_hint": doc.get("title", ""), "confidence": 0.85})
    for r in summary.get("suggested_reminders", []):
        actions.append({"kind": "reminder", "title": r.get("title"), "remind_at": r.get("remind_at"), "confidence": 0.85})
    batch_id = new_id()
    created = await create_reviews_from_actions(user, actions, "meeting", batch_id)
    return {**_clean(await meetings.find_one({"_id": item_id})), "reviews": created, "batch_id": batch_id}


# ----------------------------- Documents -----------------------------
@router.get("/documents")
async def list_documents(user: User = Depends(current_user)):
    return [_clean(d) async for d in documents.find({"owner_id": user.id, "deleted_at": None}).sort("created_at", -1)]


@router.get("/documents/{item_id}")
async def get_document(item_id: str, user: User = Depends(current_user)):
    doc = await documents.find_one({"_id": item_id, "owner_id": user.id, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Not found")
    return _clean(doc)


@router.delete("/documents/{item_id}")
async def delete_document(item_id: str, user: User = Depends(current_user)):
    await documents.update_one({"_id": item_id, "owner_id": user.id}, {"$set": {"deleted_at": now_utc()}})
    return {"ok": True}


@router.post("/documents/{item_id}/keep")
async def keep_document(item_id: str, body: dict, user: User = Depends(current_user)):
    doc = await documents.find_one({"_id": item_id, "owner_id": user.id, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Not found")
    kept = bool(body.get("kept", True))
    await documents.update_one({"_id": item_id}, {"$set": {"kept": kept, "updated_at": now_utc()}})
    return {"ok": True, "kept": kept}


@router.post("/documents/extract")
async def extract_doc(body: dict, user: User = Depends(current_user)):
    image_b64 = body.get("image_base64")
    if not image_b64:
        raise HTTPException(400, "image_base64 is required")
    try:
        metric = await check_and_reserve(user, "document_ai")
        data = await ai.extract_document(image_b64, body.get("mime_type", "image/jpeg"))
    except Exception as e:
        raise _ai_error(e)
    await record_usage(user, metric or "document_pages", 1)
    document = Document(
        owner_id=user.id, title=data.get("title", "Document"), doc_type=data.get("doc_type", "general"),
        extracted=data.get("fields", {}), text=data.get("full_text", ""),
        thumbnail=body.get("thumbnail", ""), project_id=body.get("project_id"),
    )
    await documents.insert_one(document.to_mongo())
    actions = []
    for s in data.get("suggestions", []):
        actions.append({**s, "confidence": 0.85})
    batch_id = new_id()
    created = await create_reviews_from_actions(user, actions, "document", batch_id)
    return {"document": _clean(document.to_mongo()), "reviews": created, "batch_id": batch_id}


@router.post("/documents/upload")
async def upload_document(
    file: UploadFile = File(...),
    project_id: str | None = Form(None),
    user: User = Depends(current_user),
):
    """Store the original file in Object Storage, then run Gemini extraction."""
    data = await file.read()
    if not data:
        raise HTTPException(400, "Empty file")
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(413, "File too large (max 15MB)")
    mime = file.content_type or "application/octet-stream"
    ext = (os.path.splitext(file.filename or "")[1] or "").lstrip(".").lower() or "bin"
    path = f"{objstore.APP_NAME}/uploads/{user.id}/{new_id()}.{ext}"
    try:
        await run_in_threadpool(objstore.put_object, path, data, mime)
    except objstore.StorageError as e:
        raise HTTPException(e.code, str(e))

    b64 = base64.b64encode(data).decode()
    extracted = {}
    try:
        metric = await check_and_reserve(user, "document_ai")
        extracted = await ai.extract_document(b64, mime)
    except Exception as e:
        # File is safely stored even if AI is rate-limited/unconfigured; surface a soft failure.
        extracted = {"doc_type": "general", "title": file.filename or "Document", "fields": {}, "full_text": "", "suggestions": [], "ai_error": str(e)}
    else:
        await record_usage(user, metric or "document_pages", 1)

    document = Document(
        owner_id=user.id, title=extracted.get("title") or (file.filename or "Document"),
        doc_type=extracted.get("doc_type", "general"), extracted=extracted.get("fields", {}),
        text=extracted.get("full_text", ""), storage_path=path, mime_type=mime,
        file_name=file.filename or "", size=len(data), project_id=project_id,
        expires_at=now_utc() + timedelta(days=30),
    )
    await documents.insert_one(document.to_mongo())
    actions = [{**s, "confidence": 0.85} for s in extracted.get("suggestions", []) or []]
    batch_id = new_id()
    created = await create_reviews_from_actions(user, actions, "document", batch_id)
    return {"document": _clean(document.to_mongo()), "reviews": created, "batch_id": batch_id,
            "ai_error": extracted.get("ai_error")}


@router.get("/files/{path:path}")
async def download_file(
    path: str,
    token: str | None = Query(None),
    credentials: Annotated[Optional[HTTPAuthorizationCredentials], Depends(bearer)] = None,
):
    """Serve a stored file. Auth via Bearer header OR ?token= (needed for web <img>)."""
    jwt_token = token or (credentials.credentials if credentials else None)
    if not jwt_token:
        raise HTTPException(401, "Not authenticated")
    user = await _load_user(jwt_token)
    doc = await documents.find_one({"owner_id": user.id, "storage_path": path, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "File not found")
    if doc.get("file_deleted"):
        raise HTTPException(410, "The original file was deleted after its 30-day retention period.")
    try:
        content, ctype = await run_in_threadpool(objstore.get_object, path)
    except objstore.StorageError as e:
        raise HTTPException(e.code, str(e))
    return Response(content=content, media_type=ctype)
@router.get("/suggestions")
async def list_suggestions(user: User = Depends(current_user)):
    return [_clean(d) async for d in suggestions.find(
        {"owner_id": user.id, "dismissed": False}).sort("created_at", -1).limit(10)]


@router.post("/suggestions/{item_id}/dismiss")
async def dismiss_suggestion(item_id: str, user: User = Depends(current_user)):
    await suggestions.update_one({"_id": item_id, "owner_id": user.id}, {"$set": {"dismissed": True}})
    return {"ok": True}
