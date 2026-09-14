"""Pydantic models. Uses UUID-string ids stored as Mongo `_id` so nothing that
leaves the API is ever a raw ObjectId. All documents extend BaseDocument and
round-trip through to_mongo()/from_mongo() — never spread raw dicts.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, EmailStr, Field


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return uuid4().hex


# --- Roles / enums (plain strings) ---
ROLE_USER = "USER"
ROLE_ADMIN = "ADMIN"
ROLE_SUPER_ADMIN = "SUPER_ADMIN"

# Review statuses
RV_PENDING = "PENDING_REVIEW"
RV_NEEDS_ATTENTION = "NEEDS_ATTENTION"
RV_APPROVED = "APPROVED"
RV_REJECTED = "REJECTED"


class BaseDocument(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    id: str = Field(default_factory=new_id)
    created_at: datetime = Field(default_factory=now_utc)
    updated_at: datetime = Field(default_factory=now_utc)
    deleted_at: Optional[datetime] = None

    def to_mongo(self) -> dict:
        d = self.model_dump()
        d["_id"] = d.pop("id")
        return d

    @classmethod
    def from_mongo(cls, doc: Optional[dict]):
        if not doc:
            return None
        doc = dict(doc)
        if "_id" in doc:
            doc["id"] = doc.pop("_id")
        return cls(**doc)


# ---------------------------------------------------------------------------
# User
# ---------------------------------------------------------------------------
DEFAULT_USER_SETTINGS = {
    "theme": "system",  # light | dark | system
    "review_duration_minutes": 120,  # 0 == off (auto approve immediately)
    "auto_create_projects": "ask",  # ask | auto
    "voice_language": "auto",
    "live_transcript": True,
    "voice_feedback": True,
    "vibration": True,
    "auto_stop": True,
    "auto_stop_sensitivity": "normal",  # fast | normal | relaxed
    "ai_search": True,
    "ai_personalization": True,
    "notifications": True,
}


class User(BaseDocument):
    email: EmailStr
    password_hash: str
    name: str = ""
    phone: str = ""
    role: str = ROLE_USER
    is_active: bool = True
    plan_key: str = "free"
    feature_overrides: dict[str, bool] = Field(default_factory=dict)
    temp_premium_until: Optional[datetime] = None
    settings: dict[str, Any] = Field(default_factory=lambda: dict(DEFAULT_USER_SETTINGS))
    google_connected: dict[str, bool] = Field(default_factory=dict)
    consent_accepted: bool = False


class UserPublic(BaseModel):
    id: str
    email: EmailStr
    name: str
    phone: str = ""
    role: str
    plan_key: str
    is_active: bool
    settings: dict[str, Any]
    google_connected: dict[str, bool]
    feature_overrides: dict[str, bool] = Field(default_factory=dict)
    created_at: datetime


def user_public(u: User) -> dict:
    return UserPublic(
        id=u.id, email=u.email, name=u.name, phone=u.phone, role=u.role, plan_key=u.plan_key,
        is_active=u.is_active, settings=u.settings, google_connected=u.google_connected,
        feature_overrides=u.feature_overrides, created_at=u.created_at,
    ).model_dump()


# ---------------------------------------------------------------------------
# Auth request bodies
# ---------------------------------------------------------------------------
class SignupBody(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str = ""


class LoginBody(BaseModel):
    email: EmailStr
    password: str


class ForgotBody(BaseModel):
    email: EmailStr


class ResetBody(BaseModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)


class SettingsUpdate(BaseModel):
    settings: dict[str, Any]


# ---------------------------------------------------------------------------
# Core content documents
# ---------------------------------------------------------------------------
class Project(BaseDocument):
    owner_id: str
    name: str
    description: str = ""
    color: str = ""
    icon: str = ""
    parent_id: Optional[str] = None
    pinned: bool = False
    archived: bool = False
    order: int = 0
    ai_summary: str = ""


class Task(BaseDocument):
    owner_id: str
    title: str
    description: str = ""
    project_id: Optional[str] = None
    priority: str = "medium"  # low | medium | high | urgent
    status: str = "open"  # open | in_progress | completed
    due_at: Optional[datetime] = None
    reminder_at: Optional[datetime] = None
    recurrence: Optional[str] = None
    people: list[str] = Field(default_factory=list)
    checklist: list[dict] = Field(default_factory=list)  # [{text, done}]
    attachments: list[dict] = Field(default_factory=list)
    depends_on: list[str] = Field(default_factory=list)
    source: str = "manual"
    completed_at: Optional[datetime] = None


class Event(BaseDocument):
    owner_id: str
    title: str
    description: str = ""
    project_id: Optional[str] = None
    start_at: datetime
    end_at: Optional[datetime] = None
    location: str = ""
    participants: list[str] = Field(default_factory=list)
    recurrence: Optional[str] = None
    reminder_at: Optional[datetime] = None
    source: str = "manual"
    cancelled: bool = False


class Reminder(BaseDocument):
    owner_id: str
    title: str
    project_id: Optional[str] = None
    remind_at: Optional[datetime] = None
    kind: str = "time"  # time | date | deadline | follow_up | recurring | conditional
    condition: str = ""
    recurrence: Optional[str] = None
    linked_task_id: Optional[str] = None
    linked_event_id: Optional[str] = None
    done: bool = False
    source: str = "manual"


class Note(BaseDocument):
    owner_id: str
    title: str = ""
    body: str = ""
    project_id: Optional[str] = None
    ai_summary: str = ""
    attachments: list[dict] = Field(default_factory=list)
    shared_with: list[str] = Field(default_factory=list)


class Meeting(BaseDocument):
    owner_id: str
    title: str = "Untitled Meeting"
    project_id: Optional[str] = None
    status: str = "recording"  # recording | processing | ready | failed
    duration_seconds: int = 0
    language: str = "auto"
    transcript: str = ""
    segments: list[dict] = Field(default_factory=list)  # [{speaker, text, ts}]
    summary_short: str = ""
    summary_detailed: str = ""
    decisions: list[str] = Field(default_factory=list)
    key_points: list[str] = Field(default_factory=list)
    questions: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)
    action_items: list[dict] = Field(default_factory=list)
    bookmarks: list[dict] = Field(default_factory=list)
    audio_path: str = ""  # object-storage key of the original recording
    audio_mime: str = ""
    expires_at: Optional[datetime] = None  # original recording auto-delete date
    kept: bool = False  # user chose "Keep saved" (skip auto-delete)
    file_deleted: bool = False
    retain_transcript: bool = True


class Document(BaseDocument):
    owner_id: str
    title: str = "Document"
    project_id: Optional[str] = None
    doc_type: str = "general"
    extracted: dict = Field(default_factory=dict)
    text: str = ""
    thumbnail: str = ""  # optional small data-uri preview
    storage_path: str = ""  # object-storage key of the original file
    mime_type: str = ""
    file_name: str = ""
    size: int = 0
    status: str = "ready"
    expires_at: Optional[datetime] = None  # original file auto-delete date
    kept: bool = False
    file_deleted: bool = False


class Review(BaseDocument):
    owner_id: str
    kind: str  # task | event | reminder
    source: str = "ai"  # voice | meeting | document | ai
    status: str = RV_PENDING
    payload: dict = Field(default_factory=dict)
    title: str = ""
    confidence: float = 0.8
    reasons: list[str] = Field(default_factory=list)  # flags for NEEDS_ATTENTION
    auto_approve_at: Optional[datetime] = None
    resolved_at: Optional[datetime] = None
    created_entity_id: Optional[str] = None
    batch_id: Optional[str] = None
    project_id: Optional[str] = None


class Notification(BaseDocument):
    owner_id: str
    type: str
    title: str
    body: str = ""
    read: bool = False
    data: dict = Field(default_factory=dict)


class Contact(BaseDocument):
    owner_id: str
    name: str = ""
    phone: str = ""
    email: str = ""
    source: str = "manual"  # manual | device | google | sage_friend
    external_id: str = ""  # device/google contact id for dedupe
    sage_user_id: Optional[str] = None  # set if matched to a Sage account
    favorite: bool = False
    archived: bool = False
    notes: str = ""


class Share(BaseDocument):
    owner_id: str  # sender
    type: str  # task | event
    recipient_user_id: Optional[str] = None  # set if recipient is on Sage
    recipient_name: str = ""
    recipient_contact_id: Optional[str] = None
    payload: dict = Field(default_factory=dict)
    status: str = "sent"  # sent | accepted | declined | maybe | in_progress | completed
    channel: str = "sage"  # sage | whatsapp
    created_entity_id: Optional[str] = None  # entity created in recipient account
    note: str = ""


class Invite(BaseDocument):
    owner_id: str  # inviter
    token: str
    name: str = ""
    phone: str = ""
    contact_id: Optional[str] = None
    accepted_by: Optional[str] = None
    status: str = "sent"  # sent | accepted


class Suggestion(BaseDocument):
    owner_id: str
    title: str
    body: str = ""
    action: str = ""  # e.g. create_task, create_event
    data: dict = Field(default_factory=dict)
    dismissed: bool = False


class AuditLog(BaseDocument):
    actor_id: str
    actor_email: str = ""
    action: str
    target: str = ""
    meta: dict = Field(default_factory=dict)


# Plans & features are admin-editable; use plain dicts stored directly.
class PlanModel(BaseDocument):
    key: str
    name: str
    description: str = ""
    display_order: int = 0
    recommended: bool = False
    is_active: bool = True
    monthly_price_hint: str = ""
    annual_price_hint: str = ""
    store_product_monthly: str = ""
    store_product_annual: str = ""
    features: dict[str, dict] = Field(default_factory=dict)  # key -> {enabled, limit}
