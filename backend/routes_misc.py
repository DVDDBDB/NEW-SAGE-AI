"""Misc user routes: home dashboard aggregate, notifications, public plans,
and a minimal Sage Friends system."""
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException

from db import (
    events,
    friends,
    notifications,
    plans as plans_coll,
    reviews,
    suggestions,
    tasks,
    users,
)
from models import Notification, User, new_id, now_utc, RV_NEEDS_ATTENTION, RV_PENDING
from routes_push import send_push
from security import current_user

router = APIRouter(tags=["misc"])


def _clean(doc: dict) -> dict:
    doc = dict(doc)
    doc["id"] = doc.pop("_id", doc.get("id"))
    doc.pop("owner_id", None)
    return doc


_PRIO_RANK = {"urgent": 0, "high": 1, "medium": 2, "low": 3}


@router.get("/home")
async def home(user: User = Depends(current_user)):
    now = now_utc()
    scope = {"owner_id": user.id, "deleted_at": None}

    # Next event = earliest not-cancelled event that hasn't ended yet.
    # Effective end = end_at if present, else start_at (no-end events are past after start).
    next_event_doc = await events.find_one(
        {**scope, "cancelled": {"$ne": True}, "$or": [
            {"end_at": {"$ne": None, "$gte": now}},
            {"end_at": None, "start_at": {"$gte": now}},
        ]},
        sort=[("start_at", 1)],
    )

    # Important tasks: incomplete, not cancelled. Rank by overdue → due-soon → priority.
    active = [d async for d in tasks.find(
        {**scope, "status": {"$nin": ["completed", "cancelled"]}})]

    def _score(d: dict) -> tuple:
        due = d.get("due_at")
        is_overdue = bool(due and due < now)
        due_ts = due.timestamp() if due else float("inf")
        return (0 if is_overdue else 1, _PRIO_RANK.get(d.get("priority"), 2), due_ts)

    active.sort(key=_score)
    important = []
    for d in active[:5]:
        row = _clean(d)
        due = d.get("due_at")
        row["overdue"] = bool(due and due < now)
        important.append(row)

    pending_reviews = await reviews.count_documents(
        {**scope, "status": {"$in": [RV_PENDING, RV_NEEDS_ATTENTION]}})
    overdue = await tasks.count_documents(
        {**scope, "status": {"$nin": ["completed", "cancelled"]}, "due_at": {"$ne": None, "$lt": now}})
    suggs = [_clean(d) async for d in suggestions.find(
        {"owner_id": user.id, "dismissed": False}).sort("created_at", -1).limit(5)]
    return {
        "greeting_name": user.name or user.email.split("@")[0],
        "next_event": _clean(next_event_doc) if next_event_doc else None,
        "important_tasks": important,
        "pending_reviews": pending_reviews,
        "overdue": overdue,
        "suggestions": suggs,
    }


# ----------------------------- Notifications -----------------------------
@router.get("/notifications")
async def list_notifications(user: User = Depends(current_user)):
    return [_clean(d) async for d in notifications.find(
        {"owner_id": user.id}).sort("created_at", -1).limit(100)]


@router.post("/notifications/{item_id}/read")
async def read_notification(item_id: str, user: User = Depends(current_user)):
    await notifications.update_one({"_id": item_id, "owner_id": user.id}, {"$set": {"read": True}})
    return {"ok": True}


@router.post("/notifications/read-all")
async def read_all(user: User = Depends(current_user)):
    await notifications.update_many({"owner_id": user.id, "read": False}, {"$set": {"read": True}})
    return {"ok": True}


# ----------------------------- Plans (public) -----------------------------
@router.get("/plans")
async def public_plans(user: User = Depends(current_user)):
    docs = [d async for d in plans_coll.find({"is_active": True}).sort("display_order", 1)]
    for d in docs:
        d["key"] = d.pop("_id")
    return docs


# ----------------------------- Sage Friends -----------------------------
@router.get("/friends")
async def list_friends(user: User = Depends(current_user)):
    accepted, incoming, outgoing = [], [], []
    async for d in friends.find({"$or": [{"requester_id": user.id}, {"recipient_id": user.id}]}):
        other_id = d["recipient_id"] if d["requester_id"] == user.id else d["requester_id"]
        odoc = await users.find_one({"_id": other_id})
        other = {"id": other_id, "email": odoc.get("email") if odoc else "", "name": odoc.get("name") if odoc else ""}
        entry = {"id": d["_id"], "status": d["status"], "user": other}
        if d["status"] == "accepted":
            accepted.append(entry)
        elif d["status"] == "pending":
            (incoming if d["recipient_id"] == user.id else outgoing).append(entry)
    return {"friends": accepted, "incoming": incoming, "outgoing": outgoing}


@router.post("/friends/request")
async def friend_request(body: dict, user: User = Depends(current_user)):
    email = (body.get("email") or "").strip().lower()
    phone = (body.get("phone") or "").strip()
    target = None
    if email:
        target = await users.find_one({"email": email})
    if not target and phone:
        digits = "".join(c for c in phone if c.isdigit())[-10:]
        if digits:
            target = await users.find_one({"phone": {"$regex": f"{digits}$"}})
    if not target:
        # Not a Sage user — create an invite link so the user can invite them.
        from db import invites as invites_coll
        token = new_id()[:10]
        await invites_coll.insert_one({"_id": new_id(), "owner_id": user.id, "token": token,
                                       "name": body.get("name", ""), "phone": phone,
                                       "status": "sent", "created_at": now_utc()})
        from config import settings as _s
        base = (_s.web_app_url or "").rstrip("/")
        link = f"{base}/invite/{token}" if base else f"sage://invite/{token}"
        text = f"Hi! Join me on Sage — my AI assistant — so we can share tasks and plans: {link}"
        return {"ok": True, "invite": True, "link": link, "text": text, "phone": phone}
    if target["_id"] == user.id:
        raise HTTPException(400, "You cannot add yourself")
    existing = await friends.find_one({"$or": [
        {"requester_id": user.id, "recipient_id": target["_id"]},
        {"requester_id": target["_id"], "recipient_id": user.id},
    ]})
    if existing:
        raise HTTPException(409, "A connection already exists")
    doc = {"_id": new_id(), "requester_id": user.id, "recipient_id": target["_id"],
           "status": "pending", "created_at": now_utc()}
    await friends.insert_one(doc)
    action_url = f"/friend-request/{doc['_id']}"
    n = Notification(owner_id=target["_id"], type="friend_request",
                     title="New friend request", body=f"{user.name or user.email} wants to connect",
                     data={"action_url": action_url, "request_id": doc["_id"]})
    await notifications.insert_one(n.to_mongo())
    try:
        await send_push([target["_id"]], {"title": "New friend request",
                                          "message": f"{user.name or user.email} wants to connect on Sage",
                                          "action_url": action_url})
    except Exception:
        pass
    from config import settings as _s
    base = (_s.web_app_url or "").rstrip("/")
    link = f"{base}/friend-request/{doc['_id']}" if base else f"sage://friend-request/{doc['_id']}"
    return {"ok": True, "invite": False, "request_id": doc["_id"], "link": link}


@router.get("/friends/{item_id}")
async def get_friend(item_id: str, user: User = Depends(current_user)):
    doc = await friends.find_one({"_id": item_id})
    if not doc:
        raise HTTPException(404, "This friend request link is invalid or was removed.")
    is_recipient = doc["recipient_id"] == user.id
    is_requester = doc["requester_id"] == user.id
    if not (is_recipient or is_requester):
        raise HTTPException(403, "This friend request isn't addressed to you.")
    other_id = doc["requester_id"] if is_recipient else doc["recipient_id"]
    odoc = await users.find_one({"_id": other_id})
    return {
        "id": doc["_id"], "status": doc["status"],
        "is_recipient": is_recipient, "is_requester": is_requester,
        "user": {"id": other_id, "name": (odoc or {}).get("name", ""), "email": (odoc or {}).get("email", "")},
    }


@router.post("/friends/{item_id}/respond")
async def friend_respond(item_id: str, body: dict, user: User = Depends(current_user)):
    action = body.get("action")  # accept | decline | block
    doc = await friends.find_one({"_id": item_id, "$or": [
        {"recipient_id": user.id}, {"requester_id": user.id}]})
    if not doc:
        raise HTTPException(404, "Request not found")
    if action == "block":
        await friends.update_one({"_id": item_id}, {"$set": {"status": "blocked", "blocked_by": user.id}})
        return {"ok": True, "status": "blocked"}
    if doc.get("recipient_id") != user.id:
        raise HTTPException(403, "Only the recipient can respond")
    status = "accepted" if action == "accept" else "declined"
    await friends.update_one({"_id": item_id}, {"$set": {"status": status}})
    if status == "accepted":
        n = Notification(owner_id=doc["requester_id"], type="friend_accepted",
                         title="Friend request accepted",
                         body=f"{user.name or user.email} accepted your request")
        await notifications.insert_one(n.to_mongo())
        requester = await users.find_one({"_id": doc["requester_id"]})
        rname = (requester or {}).get("name") or (requester or {}).get("email") or "your new friend"
        n2 = Notification(owner_id=user.id, type="friend_accepted",
                          title="You're now connected",
                          body=f"You and {rname} are now Sage friends")
        await notifications.insert_one(n2.to_mongo())
        try:
            await send_push([doc["requester_id"]], {"title": "Friend request accepted",
                                                    "message": f"{user.name or user.email} is now your Sage friend",
                                                    "action_url": "/friends"})
            await send_push([user.id], {"title": "You're now connected",
                                        "message": f"You and {rname} are now Sage friends",
                                        "action_url": "/friends"})
        except Exception:
            pass
    return {"ok": True, "status": status}


@router.delete("/friends/{item_id}")
async def friend_remove(item_id: str, user: User = Depends(current_user)):
    await friends.delete_one({"_id": item_id, "$or": [
        {"requester_id": user.id}, {"recipient_id": user.id}]})
    return {"ok": True}
