"""Lightweight revision history: snapshot the previous state on every edit."""
from db import revisions
from models import new_id, now_utc


async def record_revision(coll: str, item_id: str, owner_id: str, snapshot: dict) -> None:
    doc = dict(snapshot or {})
    doc.pop("_id", None)
    await revisions.insert_one({
        "_id": new_id(), "coll": coll, "item_id": item_id, "owner_id": owner_id,
        "snapshot": doc, "created_at": now_utc(),
    })


async def list_revisions(coll: str, item_id: str, owner_id: str) -> list[dict]:
    out = []
    async for d in revisions.find(
        {"coll": coll, "item_id": item_id, "owner_id": owner_id}
    ).sort("created_at", -1).limit(50):
        out.append({"id": d["_id"], "snapshot": d.get("snapshot", {}), "created_at": d.get("created_at")})
    return out
