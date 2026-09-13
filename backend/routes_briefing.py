"""Deterministic Daily Briefing + date-aware schedule queries ("Ask Sage").

Everything here is computed from the user's REAL data in their local timezone —
no AI, no hardcoded/demo values. Recurring tasks/events are expanded onto the
days they occur; shared and meeting-generated items are ordinary tasks/events in
the DB (tagged via `source`) so they appear automatically.

Timezone contract: the client sends `offset` = minutes east of UTC
(`-new Date().getTimezoneOffset()`, e.g. 330 for IST) and `date` = the client's
local calendar day as YYYY-MM-DD.
"""
from datetime import date as date_cls, datetime, timedelta, timezone

from fastapi import APIRouter, Depends

from db import events, tasks
from models import User
from security import current_user

router = APIRouter(tags=["briefing"])

_PRIO = {"urgent": 0, "high": 1, "medium": 2, "low": 3}


def _prio_rank(p: str | None) -> int:
    return _PRIO.get((p or "medium"), 2)


def _today_local(offset: int) -> date_cls:
    return (datetime.now(timezone.utc) + timedelta(minutes=offset)).date()


def _parse_day(s: str | None, offset: int) -> date_cls:
    if not s:
        return _today_local(offset)
    try:
        y, m, d = (int(x) for x in s.split("-")[:3])
        return date_cls(y, m, d)
    except Exception:
        return _today_local(offset)


def _window(day: date_cls, offset: int) -> tuple[datetime, datetime]:
    """UTC [start, end) instants for the given local calendar day."""
    local_wall = datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
    start = local_wall - timedelta(minutes=offset)
    return start, start + timedelta(days=1)


def _clean(d: dict) -> dict:
    d = dict(d)
    d["id"] = d.pop("_id", d.get("id"))
    d.pop("owner_id", None)
    return d


def _to_local_date(dt: datetime, offset: int) -> date_cls:
    return (dt + timedelta(minutes=offset)).date()


def _rec_matches(anchor_day: date_cls, recurrence: str | None, target: date_cls) -> bool:
    if target <= anchor_day:
        return False  # original occurrence handled separately (avoid duplicates)
    r = (recurrence or "").lower()
    if not r:
        return False
    if "daily" in r or "every day" in r:
        return True
    if "weekday" in r:
        return target.weekday() < 5
    if "week" in r:
        return target.weekday() == anchor_day.weekday()
    if "month" in r:
        return target.day == anchor_day.day
    if "year" in r or "annual" in r:
        return (target.month, target.day) == (anchor_day.month, anchor_day.day)
    return False


def _occurrence(anchor: datetime, target: date_cls, offset: int) -> datetime:
    local = anchor + timedelta(minutes=offset)
    local = local.replace(year=target.year, month=target.month, day=target.day)
    return local - timedelta(minutes=offset)


async def _events_on_day(uid: str, day: date_cls, offset: int) -> list[dict]:
    start, end = _window(day, offset)
    out: list[dict] = []
    async for d in events.find({"owner_id": uid, "deleted_at": None, "start_at": {"$gte": start, "$lt": end}}):
        row = _clean(d)
        row["recurring"] = False
        row["_sort"] = d["start_at"]
        out.append(row)
    async for d in events.find({"owner_id": uid, "deleted_at": None, "recurrence": {"$nin": [None, ""]}}):
        anchor = d.get("start_at")
        if not anchor:
            continue
        if _rec_matches(_to_local_date(anchor, offset), d.get("recurrence"), day):
            occ = _occurrence(anchor, day, offset)
            row = _clean(d)
            row["start_at"] = occ
            row["recurring"] = True
            row["_sort"] = occ
            out.append(row)
    out.sort(key=lambda r: r["_sort"])
    for r in out:
        r.pop("_sort", None)
    return out


async def _tasks_on_day(uid: str, day: date_cls, offset: int, include_completed: bool = False) -> list[dict]:
    start, end = _window(day, offset)
    out: list[dict] = []
    q: dict = {"owner_id": uid, "deleted_at": None, "due_at": {"$gte": start, "$lt": end}}
    if not include_completed:
        q["status"] = {"$ne": "completed"}
    async for d in tasks.find(q):
        row = _clean(d)
        row["recurring"] = False
        row["_sort"] = d["due_at"]
        out.append(row)
    async for d in tasks.find({"owner_id": uid, "deleted_at": None, "recurrence": {"$nin": [None, ""]}}):
        anchor = d.get("due_at")
        if not anchor:
            continue
        if _rec_matches(_to_local_date(anchor, offset), d.get("recurrence"), day):
            occ = _occurrence(anchor, day, offset)
            row = _clean(d)
            row["due_at"] = occ
            row["status"] = "open"  # a recurring occurrence is pending for that day
            row["recurring"] = True
            row["_sort"] = occ
            out.append(row)
    out.sort(key=lambda r: (r["_sort"], _prio_rank(r.get("priority"))))
    for r in out:
        r.pop("_sort", None)
    return out


def _is_all_day(ev: dict, offset: int) -> bool:
    start = ev.get("start_at")
    if not start:
        return False
    local = start + timedelta(minutes=offset)
    return local.hour == 0 and local.minute == 0


@router.get("/briefing/day")
async def briefing_day(date: str | None = None, offset: int = 0, user: User = Depends(current_user)):
    day = _parse_day(date, offset)
    today = _today_local(offset)
    evs = await _events_on_day(user.id, day, offset)
    all_day = [e for e in evs if _is_all_day(e, offset)]
    timed = [e for e in evs if not _is_all_day(e, offset)]
    tasks_due = await _tasks_on_day(user.id, day, offset, include_completed=False)

    start, end = _window(day, offset)
    completed: list[dict] = []
    async for d in tasks.find({"owner_id": user.id, "deleted_at": None, "status": "completed",
                               "$or": [{"completed_at": {"$gte": start, "$lt": end}},
                                       {"due_at": {"$gte": start, "$lt": end}}]}):
        completed.append(_clean(d))

    overdue: list[dict] = []
    if day >= today:  # only surface overdue on today/future views
        async for d in tasks.find({"owner_id": user.id, "deleted_at": None,
                                   "status": {"$ne": "completed"}, "due_at": {"$ne": None, "$lt": start}}):
            overdue.append(_clean(d))
        overdue.sort(key=lambda r: (r.get("due_at") or start, _prio_rank(r.get("priority"))))

    return {
        "date": day.isoformat(),
        "weekday": day.strftime("%A"),
        "is_today": day == today,
        "counts": {"events": len(evs), "tasks": len(tasks_due)},
        "all_day_events": all_day,
        "timed_events": timed,
        "tasks_due": tasks_due,
        "overdue": overdue,
        "completed": completed,
    }


def _range_for(text: str, today: date_cls):
    t = (text or "").lower()
    monday = today - timedelta(days=today.weekday())
    if "next week" in t:
        nm = monday + timedelta(days=7)
        return nm, nm + timedelta(days=6), "Next week"
    if ("next 7" in t or "next seven" in t or "seven day" in t or "7 day" in t
            or "upcoming week" in t or "coming week" in t or "upcoming 7" in t):
        return today, today + timedelta(days=6), "Next 7 days"
    if "this week" in t or ("week" in t and "weekend" not in t):
        return monday, monday + timedelta(days=6), "This week"
    if "tomorrow" in t:
        nxt = today + timedelta(days=1)
        return nxt, nxt, "Tomorrow"
    if "today" in t or "tonight" in t:
        return today, today, "Today"
    return None


@router.post("/schedule/query")
async def schedule_query(body: dict, user: User = Depends(current_user)):
    text = body.get("text") or body.get("query") or ""
    offset = int(body.get("offset") or 0)
    today = _parse_day(body.get("date"), offset)
    rng = _range_for(text, today)
    if not rng:
        return {"applicable": False}
    start_day, end_day, label = rng
    lower = text.lower()
    want_tasks = not ("event" in lower and "task" not in lower)
    want_events = not ("task" in lower and "event" not in lower)
    days: list[dict] = []
    tcount = ecount = 0
    d = start_day
    while d <= end_day:
        evs = await _events_on_day(user.id, d, offset) if want_events else []
        tks = await _tasks_on_day(user.id, d, offset, include_completed=False) if want_tasks else []
        ecount += len(evs)
        tcount += len(tks)
        if evs or tks or start_day == end_day:
            days.append({"date": d.isoformat(), "weekday": d.strftime("%A"), "events": evs, "tasks": tks})
        d += timedelta(days=1)
    return {
        "applicable": True, "range": label,
        "start": start_day.isoformat(), "end": end_day.isoformat(),
        "want_tasks": want_tasks, "want_events": want_events,
        "counts": {"tasks": tcount, "events": ecount}, "days": days,
    }
