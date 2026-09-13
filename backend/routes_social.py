"""Contacts library, Sage task/event sharing (friend invitations) and invite links.

Privacy: friends never automatically see each other's private data. Sharing is
always an explicit, per-item invitation the recipient must accept before anything
is created in their account. All ownership checks are enforced server-side.
"""
import re

from fastapi import APIRouter, Depends, HTTPException

from config import settings
from db import contacts, events, friends, ignored_contacts, invites, notifications, shares, tasks, users
from models import (
    Contact,
    Event,
    Invite,
    Notification,
    Share,
    Task,
    User,
    new_id,
    now_utc,
)
from review_engine import parse_dt
from routes_push import send_push
from security import current_user

router = APIRouter(tags=["social"])


def _clean(doc: dict) -> dict:
    doc = dict(doc)
    doc["id"] = doc.pop("_id", doc.get("id"))
    doc.pop("owner_id", None)
    return doc


def _norm_phone(p: str) -> str:
    return "".join(c for c in (p or "") if c.isdigit())[-10:]


async def _is_ignored(uid: str, phone: str, email: str, ext: str) -> bool:
    ors = []
    if ext:
        ors.append({"external_id": ext})
    np = _norm_phone(phone)
    if np:
        ors.append({"phone": np})
    if email:
        ors.append({"email": email.lower()})
    if not ors:
        return False
    return bool(await ignored_contacts.find_one({"owner_id": uid, "$or": ors}))


async def _ignore_contact(uid: str, doc: dict) -> None:
    key = {"owner_id": uid, "external_id": doc.get("external_id", ""),
           "phone": _norm_phone(doc.get("phone", "")), "email": (doc.get("email", "") or "").lower()}
    await ignored_contacts.update_one(key, {"$set": {**key, "name": doc.get("name", ""),
                                                     "source": doc.get("source", ""), "created_at": now_utc()}},
                                      upsert=True)


async def _unignore_contact(uid: str, doc: dict) -> None:
    ors = []
    if doc.get("external_id"):
        ors.append({"external_id": doc["external_id"]})
    if _norm_phone(doc.get("phone", "")):
        ors.append({"phone": _norm_phone(doc.get("phone", ""))})
    if doc.get("email"):
        ors.append({"email": (doc["email"] or "").lower()})
    if ors:
        await ignored_contacts.delete_many({"owner_id": uid, "$or": ors})


async def _sage_user_for(email: str) -> dict | None:
    if not email:
        return None
    return await users.find_one({"email": email.strip().lower()})


async def _friendship(user_id: str, other_id: str) -> dict | None:
    return await friends.find_one({"$or": [
        {"requester_id": user_id, "recipient_id": other_id},
        {"requester_id": other_id, "recipient_id": user_id},
    ]})


async def _sage_status(user: User, contact: dict) -> dict:
    """Compute {sage_status, sage_user_id} for a contact row."""
    su = None
    if contact.get("sage_user_id"):
        su = await users.find_one({"_id": contact["sage_user_id"]})
    if not su:
        su = await _sage_user_for(contact.get("email", ""))
    if not su or su["_id"] == user.id:
        return {"sage_status": "invite", "sage_user_id": None}
    fr = await _friendship(user.id, su["_id"])
    if fr and fr["status"] == "accepted":
        status = "friend"
    elif fr and fr["status"] == "pending":
        status = "request_sent" if fr["requester_id"] == user.id else "request_received"
    else:
        status = "on_sage"
    return {"sage_status": status, "sage_user_id": su["_id"], "friend_id": fr["_id"] if fr else None}


# ----------------------------- Contacts -----------------------------
@router.get("/contacts")
async def list_contacts(user: User = Depends(current_user), q: str | None = None,
                        source: str | None = None, favorite: bool | None = None,
                        archived: bool = False, hidden: bool = False):
    query: dict = {"owner_id": user.id, "deleted_at": None, "archived": archived}
    query["hidden"] = True if hidden else {"$ne": True}
    if source and source != "all":
        query["source"] = source
    if favorite:
        query["favorite"] = True
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        query["$or"] = [{"name": rx}, {"phone": rx}, {"email": rx}]
    out = []
    async for d in contacts.find(query).sort("name", 1):
        row = _clean(d)
        row.update(await _sage_status(user, d))
        out.append(row)
    return out


@router.post("/contacts")
async def add_contact(body: dict, user: User = Depends(current_user)):
    name = (body.get("name") or "").strip()
    phone = (body.get("phone") or "").strip()
    email = (body.get("email") or "").strip().lower()
    if not (name or phone or email):
        raise HTTPException(400, "A name, phone or email is required")
    dedupe = [c for c in [
        {"phone": phone} if phone else None,
        {"email": email} if email else None,
    ] if c]
    existing = None
    if dedupe:
        existing = await contacts.find_one({"owner_id": user.id, "deleted_at": None, "$or": dedupe})
    if existing:
        await contacts.update_one({"_id": existing["_id"]}, {"$set": {
            "name": name or existing.get("name", ""), "phone": phone or existing.get("phone", ""),
            "email": email or existing.get("email", ""), "hidden": False, "updated_at": now_utc()}})
        return _clean(await contacts.find_one({"_id": existing["_id"]}))
    c = Contact(owner_id=user.id, name=name, phone=phone, email=email,
                source=body.get("source", "manual"), external_id=body.get("external_id", ""))
    await contacts.insert_one(c.to_mongo())
    return _clean(c.to_mongo())


@router.post("/contacts/import")
async def import_contacts(body: dict, user: User = Depends(current_user)):
    items = body.get("contacts") or []
    source = body.get("source", "device")
    imported, updated, skipped = 0, 0, 0
    for it in items:
        name = (it.get("name") or "").strip()
        phone = (it.get("phone") or "").strip()
        email = (it.get("email") or "").strip().lower()
        ext = (it.get("external_id") or "").strip()
        if not (name or phone or email):
            continue
        if await _is_ignored(user.id, phone, email, ext):
            skipped += 1
            continue
        dedupe = [c for c in [
            {"external_id": ext, "source": source} if ext else None,
            {"phone": phone} if phone else None,
            {"email": email} if email else None,
        ] if c]
        existing = await contacts.find_one({"owner_id": user.id, "deleted_at": None, "$or": dedupe}) if dedupe else None
        if existing:
            await contacts.update_one({"_id": existing["_id"]}, {"$set": {
                "name": name or existing.get("name", ""),
                "phone": phone or existing.get("phone", ""),
                "email": email or existing.get("email", ""),
                "external_id": ext or existing.get("external_id", ""),
                "updated_at": now_utc()}})
            updated += 1
        else:
            c = Contact(owner_id=user.id, name=name, phone=phone, email=email, source=source, external_id=ext)
            await contacts.insert_one(c.to_mongo())
            imported += 1
    return {"imported": imported, "updated": updated, "skipped": skipped}


@router.get("/contacts/resolve")
async def resolve_contact(query: str, channel: str = "call", user: User = Depends(current_user)):
    """Resolve a spoken name/number to saved contacts (must have a phone). Returns
    ranked matches so the client can auto-open (1 match) or ask the user to pick."""
    q = (query or "").strip()
    if not q:
        return {"matches": []}
    rx = {"$regex": re.escape(q), "$options": "i"}
    digits = "".join(c for c in q if c.isdigit())
    ors = [{"name": rx}, {"phone": rx}]
    if digits:
        ors.append({"phone": {"$regex": re.escape(digits)}})
    cur = contacts.find({"owner_id": user.id, "deleted_at": None, "phone": {"$ne": ""}, "$or": ors})
    matches = []
    async for d in cur:
        row = _clean(d)
        name = (d.get("name") or "").lower()
        exact = name == q.lower()
        starts = name.startswith(q.lower())
        row["_rank"] = 0 if exact else 1 if starts else 2
        matches.append(row)
    matches.sort(key=lambda m: m.pop("_rank", 3))
    return {"matches": matches[:10]}


@router.get("/contacts/{item_id}")
async def get_contact(item_id: str, user: User = Depends(current_user)):
    doc = await contacts.find_one({"_id": item_id, "owner_id": user.id, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Not found")
    row = _clean(doc)
    row.update(await _sage_status(user, doc))
    return row


@router.patch("/contacts/{item_id}")
async def update_contact(item_id: str, body: dict, user: User = Depends(current_user)):
    doc = await contacts.find_one({"_id": item_id, "owner_id": user.id, "deleted_at": None})
    if not doc:
        raise HTTPException(404, "Not found")
    updates = {k: v for k, v in body.items() if k in {"name", "phone", "email", "favorite", "archived", "notes"}}
    updates["updated_at"] = now_utc()
    await contacts.update_one({"_id": item_id}, {"$set": updates})
    return _clean(await contacts.find_one({"_id": item_id}))


@router.delete("/contacts/{item_id}")
async def delete_contact(item_id: str, user: User = Depends(current_user)):
    doc = await contacts.find_one({"_id": item_id, "owner_id": user.id})
    if not doc:
        return {"ok": True}
    src = doc.get("source", "manual")
    if src in ("google", "device"):
        # Synced contacts: hide from Sage (don't touch the source account) and
        # remember so the next sync/import doesn't re-add them.
        await contacts.update_one({"_id": item_id}, {"$set": {"hidden": True, "updated_at": now_utc()}})
        await _ignore_contact(user.id, doc)
        return {"ok": True, "hidden": True}
    await contacts.update_one({"_id": item_id}, {"$set": {"deleted_at": now_utc()}})
    return {"ok": True, "hidden": False}


@router.post("/contacts/{item_id}/restore")
async def restore_contact(item_id: str, user: User = Depends(current_user)):
    doc = await contacts.find_one({"_id": item_id, "owner_id": user.id})
    if not doc:
        raise HTTPException(404, "Not found")
    await contacts.update_one({"_id": item_id}, {"$set": {"hidden": False, "deleted_at": None, "updated_at": now_utc()}})
    await _unignore_contact(user.id, doc)
    return _clean(await contacts.find_one({"_id": item_id}))


# ----------------------------- Invites -----------------------------
def _invite_urls(token: str, inviter: User) -> dict:
    base = (settings.web_app_url or "").rstrip("/")
    link = f"{base}/invite/{token}" if base else f"sage://invite/{token}"
    text = (f"Hi! I'm using Sage — my AI personal assistant. Join me on Sage so we can share tasks "
            f"and plans. Get it here: {link}")
    return {"link": link, "text": text}


@router.post("/invites")
async def create_invite(body: dict, user: User = Depends(current_user)):
    token = new_id()[:10]
    inv = Invite(owner_id=user.id, token=token, name=body.get("name", ""),
                 phone=body.get("phone", ""), contact_id=body.get("contact_id"))
    await invites.insert_one(inv.to_mongo())
    urls = _invite_urls(token, user)
    return {"token": token, **urls}


@router.get("/invites")
async def list_invites(user: User = Depends(current_user)):
    return [_clean(d) async for d in invites.find({"owner_id": user.id}).sort("created_at", -1)]


# ----------------------------- Shares (task/event to friends) -----------------------------
async def _resolve_recipient(user: User, recipient: dict) -> dict:
    """Return {user_id?, name, contact_id?} for a share recipient."""
    friend_id = recipient.get("friend_user_id") or recipient.get("recipient_user_id")
    name = (recipient.get("name") or "").strip()
    contact_id = recipient.get("contact_id")
    if contact_id:
        c = await contacts.find_one({"_id": contact_id, "owner_id": user.id})
        if c:
            name = name or c.get("name", "")
            st = await _sage_status(user, c)
            if st.get("sage_status") == "friend":
                friend_id = st["sage_user_id"]
    if not friend_id and name:
        # try to match an accepted friend by name/email
        async for fr in friends.find({"status": "accepted", "$or": [
                {"requester_id": user.id}, {"recipient_id": user.id}]}):
            other = fr["recipient_id"] if fr["requester_id"] == user.id else fr["requester_id"]
            odoc = await users.find_one({"_id": other})
            if odoc and (name.lower() in (odoc.get("name", "").lower())
                         or name.lower() == odoc.get("email", "").split("@")[0].lower()):
                friend_id = other
                break
    return {"user_id": friend_id, "name": name, "contact_id": contact_id}


@router.post("/shares")
async def create_share(body: dict, user: User = Depends(current_user)):
    stype = body.get("type")
    if stype not in ("task", "event"):
        raise HTTPException(400, "type must be task or event")
    payload = body.get("payload") or {}
    rec = await _resolve_recipient(user, body.get("recipient") or {})
    share = Share(owner_id=user.id, type=stype, recipient_user_id=rec["user_id"],
                  recipient_name=rec["name"], recipient_contact_id=rec.get("contact_id"),
                  payload=payload, channel="sage" if rec["user_id"] else "whatsapp",
                  status="sent")
    await shares.insert_one(share.to_mongo())
    result = {"share": _clean(share.to_mongo())}
    if rec["user_id"]:
        n = Notification(owner_id=rec["user_id"], type=f"share_{stype}",
                         title=f"{stype.title()} from {user.name or user.email}",
                         body=payload.get("title", ""), data={"share_id": share.id, "type": stype})
        await notifications.insert_one(n.to_mongo())
        try:
            await send_push([rec["user_id"]], {"title": f"New {stype} from {user.name or user.email}",
                                               "message": payload.get("title", ""), "action_url": "/shares"})
        except Exception:
            pass
    else:
        token = new_id()[:10]
        inv = Invite(owner_id=user.id, token=token, name=rec["name"], contact_id=rec.get("contact_id"))
        await invites.insert_one(inv.to_mongo())
        urls = _invite_urls(token, user)
        title = payload.get("title", "")
        result["whatsapp"] = {"link": urls["link"],
                              "text": f"I'd like to {stype == 'task' and 'assign you a task' or 'invite you to an event'}: "
                                      f"\"{title}\". Join me on Sage to accept it: {urls['link']}"}
    return result


def _share_enrich(d: dict) -> dict:
    row = _clean(d)
    return row


@router.get("/shares")
async def list_shares(user: User = Depends(current_user)):
    outgoing = []
    async for d in shares.find({"owner_id": user.id}).sort("created_at", -1):
        outgoing.append(_clean(d))
    incoming = []
    async for d in shares.find({"recipient_user_id": user.id}).sort("created_at", -1):
        row = dict(d)
        row["id"] = row.pop("_id")
        sender = await users.find_one({"_id": row.get("owner_id")})
        row["sender_name"] = (sender.get("name") or sender.get("email")) if sender else ""
        row.pop("owner_id", None)
        incoming.append(row)
    return {"outgoing": outgoing, "incoming": incoming}


async def _create_shared_entity(recipient_id: str, share: Share) -> str:
    p = share.payload
    if share.type == "task":
        t = Task(owner_id=recipient_id, title=p.get("title", "Untitled"),
                 description=p.get("description", ""), priority=p.get("priority", "medium"),
                 due_at=parse_dt(p.get("due_at")), reminder_at=parse_dt(p.get("remind_at")),
                 source="shared")
        await tasks.insert_one(t.to_mongo())
        return t.id
    start = parse_dt(p.get("start_at")) or now_utc()
    e = Event(owner_id=recipient_id, title=p.get("title", "Untitled"),
              description=p.get("description", ""), start_at=start, end_at=parse_dt(p.get("end_at")),
              location=p.get("location", ""), reminder_at=parse_dt(p.get("remind_at")), source="shared")
    await events.insert_one(e.to_mongo())
    return e.id


@router.post("/shares/{item_id}/respond")
async def respond_share(item_id: str, body: dict, user: User = Depends(current_user)):
    doc = await shares.find_one({"_id": item_id, "recipient_user_id": user.id})
    share = Share.from_mongo(doc)
    if not share:
        raise HTTPException(404, "Share not found")
    action = body.get("action")  # accept | decline | maybe | in_progress | complete
    entity_id = share.created_entity_id
    status_map = {"accept": "accepted", "decline": "declined", "maybe": "maybe",
                  "in_progress": "in_progress", "complete": "completed"}
    if action not in status_map:
        raise HTTPException(400, "Invalid action")
    if action == "accept" and not entity_id:
        entity_id = await _create_shared_entity(user.id, share)
    updates = {"status": status_map[action], "updated_at": now_utc()}
    if entity_id:
        updates["created_entity_id"] = entity_id
    await shares.update_one({"_id": item_id}, {"$set": updates})
    n = Notification(owner_id=share.owner_id, type="share_update",
                     title=f"{user.name or user.email} {status_map[action]} your {share.type}",
                     body=share.payload.get("title", ""), data={"share_id": share.id})
    await notifications.insert_one(n.to_mongo())
    try:
        await send_push([share.owner_id], {"title": f"{user.name or user.email} {status_map[action]} your {share.type}",
                                           "message": share.payload.get("title", ""), "action_url": "/shares"})
    except Exception:
        pass
    return {"ok": True, "status": status_map[action], "entity_id": entity_id}