"""Mongo (motor) connection + collection handles + index creation."""
from motor.motor_asyncio import AsyncIOMotorClient

from config import settings

client = AsyncIOMotorClient(settings.mongo_url, tz_aware=True)
db = client[settings.db_name]

# Collections
users = db.users
password_resets = db.password_resets
projects = db.projects
tasks = db.tasks
events = db.events
reminders = db.reminders
notes = db.notes
meetings = db.meetings
documents = db.documents
reviews = db.reviews
plans = db.plans
features = db.features
usage = db.usage
notifications = db.notifications
friends = db.friends
contacts = db.contacts
ignored_contacts = db.ignored_contacts
shares = db.shares
invites = db.invites
revisions = db.revisions
audit_logs = db.audit_logs
app_config = db.app_config
suggestions = db.suggestions


async def ensure_indexes() -> None:
    await users.create_index("email", unique=True, name="uniq_email")
    await password_resets.create_index("expires_at", expireAfterSeconds=0, name="reset_ttl")
    for coll in (projects, tasks, events, reminders, notes, meetings, documents, reviews):
        await coll.create_index([("owner_id", 1), ("deleted_at", 1)], name="owner_del")
    await contacts.create_index([("owner_id", 1), ("deleted_at", 1)], name="contacts_owner")
    await reviews.create_index("auto_approve_at", name="auto_approve")
    await usage.create_index([("owner_id", 1), ("period", 1), ("metric", 1)], name="usage_key")
    await notifications.create_index([("owner_id", 1), ("read", 1)], name="notif_owner")


def close() -> None:
    client.close()
