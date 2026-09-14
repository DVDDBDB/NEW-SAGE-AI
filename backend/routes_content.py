"""CRUD for the core content types: projects, tasks, events, reminders, notes."""
from fastapi import APIRouter, Depends, HTTPException, Query

from db import events, notes, projects, reminders, tasks
from gemini_service import AICallError, AIConfigError, project_summary
from models import Event, Note, Project, Reminder, Task, User, now_utc
from review_engine import parse_dt
from revisions import list_revisions, record_revision
from security import current_user

router = APIRouter(tags=["content"])

_COLL = {"tasks": tasks, "events": events, "reminders": reminders, "notes": notes, "projects": projects}


@router.get("/revisions/{coll}/{item_id}")
async def get_revisions(coll: str, item_id: str, user: User = Depends(current_user)):
    if coll not in _COLL and coll != "meetings":
        raise HTTPException(404, "Unknown type")
    return await list_revisions(coll, item_id, user.id)


def _clean(doc: dict) -> dict:
    doc = dict(doc)
    doc["id"] = doc.pop("_id", doc.get("id"))
    doc.pop("owner_id", None)
    return doc


async def _list(coll, user: User, extra: dict | None = None):
    q = {"owner_id": user.id, "deleted_at": None}
    if extra:
        q.update(extra)
    return [_clean(d) async for d in coll.find(q).sort("created_at", -1)]


async def _get_or_404(coll, user: User, item_id: str):
    doc = await coll.find_one({"_id": item_id, "owner_id": user.id, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Not found")
    return doc


async def _with_project(doc: dict) -> dict:
    d = _clean(doc)
    if d.get("project_id"):
        p = await projects.find_one({"_id": d["project_id"], "deleted_at": None})
        d["project_name"] = p.get("name") if p else None
    return d


# ----------------------------- Projects -----------------------------
@router.get("/projects")
async def list_projects(user: User = Depends(current_user), archived: bool = False):
    q = {"owner_id": user.id, "deleted_at": None, "archived": archived}
    docs = [_clean(d) async for d in projects.find(q).sort([("pinned", -1), ("order", 1), ("created_at", -1)])]
    return docs


@router.post("/projects")
async def create_project(body: dict, user: User = Depends(current_user)):
    p = Project(
        owner_id=user.id, name=body.get("name", "Untitled Project"),
        description=body.get("description", ""), color=body.get("color", ""),
        icon=body.get("icon", ""), parent_id=body.get("parent_id"),
    )
    await projects.insert_one(p.to_mongo())
    return _clean(p.to_mongo())


@router.patch("/projects/{item_id}")
async def update_project(item_id: str, body: dict, user: User = Depends(current_user)):
    await _get_or_404(projects, user, item_id)
    allowed = {"name", "description", "color", "icon", "pinned", "archived", "order", "parent_id", "ai_summary"}
    updates = {k: v for k, v in body.items() if k in allowed}
    updates["updated_at"] = now_utc()
    await projects.update_one({"_id": item_id}, {"$set": updates})
    return _clean(await projects.find_one({"_id": item_id}))


@router.delete("/projects/{item_id}")
async def delete_project(item_id: str, user: User = Depends(current_user)):
    await _get_or_404(projects, user, item_id)
    await projects.update_one({"_id": item_id}, {"$set": {"deleted_at": now_utc()}})
    return {"ok": True}


@router.get("/projects/{item_id}/detail")
async def project_detail(item_id: str, user: User = Depends(current_user)):
    proj = await _get_or_404(projects, user, item_id)
    scope = {"owner_id": user.id, "deleted_at": None, "project_id": item_id}
    return {
        "project": _clean(proj),
        "tasks": [_clean(d) async for d in tasks.find(scope).sort("created_at", -1)],
        "events": [_clean(d) async for d in events.find(scope).sort("start_at", 1)],
        "reminders": [_clean(d) async for d in reminders.find(scope).sort("created_at", -1)],
        "notes": [_clean(d) async for d in notes.find(scope).sort("created_at", -1)],
    }


@router.post("/projects/{item_id}/summary")
async def generate_project_summary(item_id: str, user: User = Depends(current_user)):
    proj = await _get_or_404(projects, user, item_id)
    scope = {"owner_id": user.id, "deleted_at": None, "project_id": item_id}
    items = []
    async for d in tasks.find(scope):
        items.append({"type": "task", "title": d.get("title"), "status": d.get("status")})
    async for d in events.find(scope):
        items.append({"type": "event", "title": d.get("title")})
    async for d in notes.find(scope):
        items.append({"type": "note", "title": d.get("title"), "body": d.get("body", "")[:500]})
    try:
        summary = await project_summary(proj.get("name", ""), items)
    except AIConfigError:
        raise HTTPException(503, "AI is not configured. Add a Gemini API key to enable summaries.")
    except AICallError as e:
        raise HTTPException(502, f"AI error: {e}")
    await projects.update_one({"_id": item_id}, {"$set": {"ai_summary": summary, "updated_at": now_utc()}})
    return {"ai_summary": summary}


# ----------------------------- Tasks -----------------------------
@router.get("/tasks")
async def list_tasks(
    user: User = Depends(current_user),
    status: str | None = None,
    project_id: str | None = None,
    overdue: bool = False,
):
    q = {"owner_id": user.id, "deleted_at": None}
    if status:
        q["status"] = status
    if project_id:
        q["project_id"] = project_id
    if overdue:
        q["due_at"] = {"$ne": None, "$lt": now_utc()}
        q["status"] = {"$nin": ["completed", "cancelled"]}
    return [_clean(d) async for d in tasks.find(q).sort("due_at", 1)]


@router.get("/tasks/{item_id}")
async def get_task(item_id: str, user: User = Depends(current_user)):
    return await _with_project(await _get_or_404(tasks, user, item_id))


@router.post("/tasks")
async def create_task(body: dict, user: User = Depends(current_user)):
    t = Task(
        owner_id=user.id, title=body.get("title", "Untitled"), description=body.get("description", ""),
        project_id=body.get("project_id"), priority=body.get("priority", "medium"),
        status=body.get("status", "open"), due_at=parse_dt(body.get("due_at")),
        reminder_at=parse_dt(body.get("reminder_at")), recurrence=body.get("recurrence"),
        people=body.get("people", []) or [], checklist=body.get("checklist", []) or [],
        depends_on=body.get("depends_on", []) or [],
    )
    await tasks.insert_one(t.to_mongo())
    return _clean(t.to_mongo())


@router.patch("/tasks/{item_id}")
async def update_task(item_id: str, body: dict, user: User = Depends(current_user)):
    prev = await _get_or_404(tasks, user, item_id)
    await record_revision("tasks", item_id, user.id, prev)
    updates: dict = {}
    for k in ("title", "description", "project_id", "priority", "status", "recurrence",
              "people", "checklist", "depends_on", "attachments"):
        if k in body:
            updates[k] = body[k]
    for k in ("due_at", "reminder_at"):
        if k in body:
            updates[k] = parse_dt(body[k])
    if "due_at" in body:
        updates["overdue_notified"] = False  # re-arm overdue alert for the new due time
    if body.get("status") == "completed":
        updates["completed_at"] = now_utc()
    if body.get("status") in ("open", "in_progress"):
        updates["completed_at"] = None
    updates["updated_at"] = now_utc()
    await tasks.update_one({"_id": item_id}, {"$set": updates})
    return _clean(await tasks.find_one({"_id": item_id}))


@router.delete("/tasks/{item_id}")
async def delete_task(item_id: str, user: User = Depends(current_user)):
    await _get_or_404(tasks, user, item_id)
    await tasks.update_one({"_id": item_id}, {"$set": {"deleted_at": now_utc()}})
    return {"ok": True}


# ----------------------------- Events -----------------------------
@router.get("/events")
async def list_events(user: User = Depends(current_user), project_id: str | None = None):
    q = {"owner_id": user.id, "deleted_at": None}
    if project_id:
        q["project_id"] = project_id
    return [_clean(d) async for d in events.find(q).sort("start_at", 1)]


@router.get("/events/{item_id}")
async def get_event(item_id: str, user: User = Depends(current_user)):
    return await _with_project(await _get_or_404(events, user, item_id))


@router.post("/events")
async def create_event(body: dict, user: User = Depends(current_user)):
    start = parse_dt(body.get("start_at"))
    if not start:
        raise HTTPException(400, "start_at is required")
    e = Event(
        owner_id=user.id, title=body.get("title", "Untitled"), description=body.get("description", ""),
        project_id=body.get("project_id"), start_at=start, end_at=parse_dt(body.get("end_at")),
        location=body.get("location", ""), participants=body.get("participants", []) or [],
        recurrence=body.get("recurrence"), reminder_at=parse_dt(body.get("reminder_at")),
    )
    await events.insert_one(e.to_mongo())
    return _clean(e.to_mongo())


@router.patch("/events/{item_id}")
async def update_event(item_id: str, body: dict, user: User = Depends(current_user)):
    prev = await _get_or_404(events, user, item_id)
    await record_revision("events", item_id, user.id, prev)
    updates: dict = {}
    for k in ("title", "description", "project_id", "location", "participants", "recurrence", "cancelled"):
        if k in body:
            updates[k] = body[k]
    for k in ("start_at", "end_at", "reminder_at"):
        if k in body:
            updates[k] = parse_dt(body[k])
    if "reminder_at" in body:
        updates["event_reminded"] = False  # re-arm the reminder for the new time
    updates["updated_at"] = now_utc()
    await events.update_one({"_id": item_id}, {"$set": updates})
    return _clean(await events.find_one({"_id": item_id}))


@router.delete("/events/{item_id}")
async def delete_event(item_id: str, user: User = Depends(current_user)):
    await _get_or_404(events, user, item_id)
    await events.update_one({"_id": item_id}, {"$set": {"deleted_at": now_utc()}})
    return {"ok": True}


# ----------------------------- Reminders -----------------------------
@router.get("/reminders")
async def list_reminders(user: User = Depends(current_user)):
    return await _list(reminders, user)


@router.post("/reminders")
async def create_reminder(body: dict, user: User = Depends(current_user)):
    r = Reminder(
        owner_id=user.id, title=body.get("title", "Untitled"), project_id=body.get("project_id"),
        remind_at=parse_dt(body.get("remind_at")), kind=body.get("kind", "time"),
        condition=body.get("condition", ""), recurrence=body.get("recurrence"),
        linked_task_id=body.get("linked_task_id"), linked_event_id=body.get("linked_event_id"),
    )
    await reminders.insert_one(r.to_mongo())
    return _clean(r.to_mongo())


@router.patch("/reminders/{item_id}")
async def update_reminder(item_id: str, body: dict, user: User = Depends(current_user)):
    prev = await _get_or_404(reminders, user, item_id)
    await record_revision("reminders", item_id, user.id, prev)
    updates: dict = {}
    for k in ("title", "project_id", "kind", "condition", "recurrence", "done"):
        if k in body:
            updates[k] = body[k]
    if "remind_at" in body:
        updates["remind_at"] = parse_dt(body["remind_at"])
    updates["updated_at"] = now_utc()
    await reminders.update_one({"_id": item_id}, {"$set": updates})
    return _clean(await reminders.find_one({"_id": item_id}))


@router.delete("/reminders/{item_id}")
async def delete_reminder(item_id: str, user: User = Depends(current_user)):
    await _get_or_404(reminders, user, item_id)
    await reminders.update_one({"_id": item_id}, {"$set": {"deleted_at": now_utc()}})
    return {"ok": True}


# ----------------------------- Notes -----------------------------
@router.get("/notes")
async def list_notes(user: User = Depends(current_user), project_id: str | None = None):
    q = {"owner_id": user.id, "deleted_at": None}
    if project_id:
        q["project_id"] = project_id
    return [_clean(d) async for d in notes.find(q).sort("updated_at", -1)]


@router.post("/notes")
async def create_note(body: dict, user: User = Depends(current_user)):
    n = Note(
        owner_id=user.id, title=body.get("title", ""), body=body.get("body", ""),
        project_id=body.get("project_id"),
    )
    await notes.insert_one(n.to_mongo())
    return _clean(n.to_mongo())


@router.patch("/notes/{item_id}")
async def update_note(item_id: str, body: dict, user: User = Depends(current_user)):
    prev = await _get_or_404(notes, user, item_id)
    await record_revision("notes", item_id, user.id, prev)
    updates = {k: v for k, v in body.items() if k in {"title", "body", "project_id", "ai_summary"}}
    updates["updated_at"] = now_utc()
    await notes.update_one({"_id": item_id}, {"$set": updates})
    return _clean(await notes.find_one({"_id": item_id}))


@router.delete("/notes/{item_id}")
async def delete_note(item_id: str, user: User = Depends(current_user)):
    await _get_or_404(notes, user, item_id)
    await notes.update_one({"_id": item_id}, {"$set": {"deleted_at": now_utc()}})
    return {"ok": True}
