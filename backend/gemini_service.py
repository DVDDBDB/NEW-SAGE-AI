"""Centralized Gemini AI service. Every AI call in Sage goes through here so
model selection stays configurable and secrets never leak. Uses the user's own
Gemini API key (backend .env). If the key is absent, callers get a clear
'Configuration Required' error instead of fake results.
"""
import json
import logging
import re
from typing import Optional

from emergentintegrations.llm.chat import (
    FileContent,
    ImageContent,
    LlmChat,
    UserMessage,
)

from config import settings
from entitlements import get_app_config
from models import new_id

logger = logging.getLogger("sage.gemini")


class AIConfigError(Exception):
    """Raised when Gemini is not configured (no API key)."""


class AICallError(Exception):
    """Raised when a Gemini call fails at runtime."""


def is_configured() -> bool:
    return bool(settings.gemini_api_key)


async def status() -> str:
    """configured | not_configured (does not spend tokens)."""
    return "configured" if is_configured() else "not_configured"


def _extract_json(text: str):
    """Robustly pull a JSON object/array out of a model response."""
    if not text:
        raise AICallError("Empty AI response")
    cleaned = text.strip()
    # strip ```json fences
    fence = re.search(r"```(?:json)?\s*(.*?)```", cleaned, re.DOTALL)
    if fence:
        cleaned = fence.group(1).strip()
    try:
        return json.loads(cleaned)
    except Exception:
        pass
    # fall back: first {...} or [...] block
    for opener, closer in (("{", "}"), ("[", "]")):
        start = cleaned.find(opener)
        end = cleaned.rfind(closer)
        if start != -1 and end != -1 and end > start:
            try:
                return json.loads(cleaned[start:end + 1])
            except Exception:
                continue
    raise AICallError("Could not parse AI response as JSON")


async def _chat(system: str, multimodal: bool = False) -> LlmChat:
    if not is_configured():
        raise AIConfigError("Gemini API key is not configured.")
    cfg = await get_app_config()
    model = cfg.get("gemini_model_multimodal" if multimodal else "gemini_model_text") or "gemini-3.6-flash"
    return LlmChat(
        api_key=settings.gemini_api_key,
        session_id=new_id(),
        system_message=system,
    ).with_model("gemini", model)


async def _send_text(system: str, prompt: str) -> str:
    chat = await _chat(system)
    try:
        return await chat.send_message(UserMessage(text=prompt))
    except Exception as e:  # noqa
        logger.exception("Gemini text call failed")
        raise AICallError(str(e))


async def _send_json(system: str, prompt: str):
    return _extract_json(await _send_text(system, prompt))


# ---------------------------------------------------------------------------
# High level capabilities
# ---------------------------------------------------------------------------
PLANNER_SYSTEM = (
    "You are Sage, an AI personal-assistant intent engine. Convert one natural-language "
    "instruction (which may contain MULTIPLE commands) into a list of concrete, structured "
    "actions. Understand English, Hindi, Gujarati and mixed speech. Reply with STRICT JSON only.\n"
    "Schema: {\"summary\": string, \"actions\": [{\n"
    "  \"intent\": one of [\"create_task\",\"create_event\",\"create_reminder\",\"create_note\","
    "\"create_project\",\"search\",\"complete_task\",\"reschedule_event\",\"modify_task\","
    "\"assign_task\",\"invite_event\",\"whatsapp\",\"email\",\"call\",\"music\"],\n"
    "  \"title\": string, \"description\": string, \"project_hint\": string,\n"
    "  \"due_at\": ISO8601|null, \"start_at\": ISO8601|null, \"end_at\": ISO8601|null, \"remind_at\": ISO8601|null,\n"
    "  \"people\": [string], \"recipients\": [string], \"location\": string, \"priority\": \"low|medium|high|urgent\", \"condition\": string,\n"
    "  \"contact\": string, \"phone\": string, \"message\": string, \"subject\": string,\n"
    "  \"query\": string, \"music_query\": string,\n"
    "  \"confidence\": number 0..1, \"confidence_level\": \"HIGH|MEDIUM|LOW\",\n"
    "  \"needs_attention\": boolean, \"attention_reasons\": [string]}]}\n"
    "Rules: split compound instructions into separate actions. When the user asks to give/assign a task "
    "to another PERSON (e.g. 'ask Pranali to send the quotation by 5'), use intent 'assign_task' with that "
    "person's name(s) in 'recipients' and the task in title/description/due_at/priority. When the user invites "
    "one or more PEOPLE to a meeting/event (e.g. 'invite Pranali and Rajesh for a meeting tomorrow at 5'), use "
    "intent 'invite_event' with the names in 'recipients' and start_at/end_at/location/title. "
    "For a personal task/event/reminder for the USER themselves, use create_*. "
    "For messaging use whatsapp/email; put the phone number in 'phone' only if the user spoke digits, otherwise "
    "put the name in 'contact'. For 'call' put contact/phone. For music put 'music_query'. For searches put 'query'. "
    "TIMEZONE: the provided current datetime includes the user's UTC offset. Interpret ALL spoken and relative "
    "times ('tomorrow at 4 PM', 'Friday at 5', 'next Monday morning') in that SAME local timezone and RETURN every "
    "timestamp in ISO8601 WITH that same offset — never convert to UTC and never output a bare 'Z' time. "
    "Set confidence_level LOW (and needs_attention true with reasons) when date/time is unclear, a person "
    "is ambiguous, a search match is uncertain, or an existing item would be changed/deleted. Use HIGH only "
    "for clear, unambiguous commands."
)


async def plan_actions(text: str, context: str = "") -> dict:
    prompt = f"Current datetime (ISO, user local): {context}\n\nInstruction:\n\"\"\"{text}\"\"\""
    data = await _send_json(PLANNER_SYSTEM, prompt)
    if isinstance(data, list):
        data = {"summary": "", "actions": data}
    data.setdefault("actions", [])
    return data


SEARCH_SYSTEM = (
    "You are Sage's personal-memory search. Answer the user's question using ONLY the "
    "provided context items (their own tasks, events, notes, meetings, documents). "
    "Be concise and specific. Reply with STRICT JSON only: "
    "{\"answer\": string, \"citations\": [{\"type\": string, \"id\": string, \"title\": string}]}. "
    "If the context has no relevant information, say so honestly in answer with empty citations."
)


async def ai_search(query: str, context_items: list[dict]) -> dict:
    ctx = json.dumps(context_items)[:24000]
    prompt = f"CONTEXT ITEMS (JSON):\n{ctx}\n\nQUESTION: {query}"
    data = await _send_json(SEARCH_SYSTEM, prompt)
    if not isinstance(data, dict):
        data = {"answer": str(data), "citations": []}
    data.setdefault("answer", "")
    data.setdefault("citations", [])
    return data


BRIEFING_SYSTEM = (
    "You are Sage delivering a concise, actionable daily briefing. You are given STRICT "
    "JSON with the user's REAL data for today: events, tasks_due, overdue, reminders, "
    "payments, shared items and a pending_reviews count. Use ONLY this data — never invent "
    "events, tasks, times or amounts. Write plain text (no markdown symbols like * or #).\n\n"
    "Format:\n"
    "1) A one-line greeting ('Good morning' — add the name if greeting_name is non-empty).\n"
    "2) 'Today you have:' followed by a short summary line using the counts (e.g. '3 events, "
    "5 tasks due, 1 overdue task', mention payments and pending reviews if present).\n"
    "3) 'First Priority' — one sentence naming the single most important thing (prefer an "
    "overdue or high/urgent task, or a task tied to the earliest event).\n"
    "4) 'Schedule' — each event on its own line as 'TIME — Title (location)'. Omit if none.\n"
    "5) 'Payments' — each as 'Title — Due Today' or 'Title — Overdue by X'. Omit if none.\n"
    "6) 'Overdue' — each as 'Title — overdue by X'. Omit if none.\n"
    "Keep it tight and scannable. If a section has no items, omit that whole section."
)


async def daily_briefing(context: dict) -> str:
    return (await _send_text(BRIEFING_SYSTEM, json.dumps(context)[:16000])).strip()


MEETING_SYSTEM = (
    "You are Sage's meeting analyst. Given a transcript, return STRICT JSON only: "
    "{\"summary_short\": string, \"summary_detailed\": string, \"decisions\": [string], "
    "\"key_points\": [string], \"questions\": [string], \"risks\": [string], "
    "\"action_items\": [{\"title\": string, \"assignee\": string, \"due_at\": ISO8601 or null}], "
    "\"suggested_tasks\": [{\"title\": string, \"due_at\": ISO8601 or null}], "
    "\"suggested_events\": [{\"title\": string, \"start_at\": ISO8601 or null}], "
    "\"suggested_reminders\": [{\"title\": string, \"remind_at\": ISO8601 or null}]}."
)


async def summarize_meeting(transcript: str) -> dict:
    data = await _send_json(MEETING_SYSTEM, f"TRANSCRIPT:\n{transcript[:40000]}")
    return data if isinstance(data, dict) else {}


NOTE_SYSTEM = (
    "You are Sage's note assistant. Task: {mode}. Return STRICT JSON only.\n"
    "For summary: {{\"summary\": string}}. For rewrite: {{\"text\": string}}.\n"
    "For extract: {{\"tasks\": [{{\"title\": string, \"due_at\": ISO8601 or null}}], "
    "\"events\": [{{\"title\": string, \"start_at\": ISO8601 or null}}], "
    "\"reminders\": [{{\"title\": string, \"remind_at\": ISO8601 or null}}]}}."
)


async def note_action(mode: str, body: str, context: str = "") -> dict:
    system = NOTE_SYSTEM.format(mode=mode)
    data = await _send_json(system, f"Current datetime: {context}\n\nNOTE:\n{body[:20000]}")
    return data if isinstance(data, dict) else {}


TRANSCRIBE_SYSTEM = (
    "You are Sage's transcription engine (Gemini). Transcribe the audio accurately. "
    "Support English, Hindi, Gujarati and code-mixed speech; keep the spoken language. "
    "Diarize speakers as 'Speaker 1', 'Speaker 2', etc. Return STRICT JSON only: "
    "{\"transcript\": string, \"segments\": [{\"speaker\": string, \"text\": string, \"ts\": number}]}."
)


async def transcribe_audio(audio_b64: str, mime_type: str = "audio/m4a", language: str = "auto") -> dict:
    chat = await _chat(TRANSCRIBE_SYSTEM, multimodal=True)
    msg = UserMessage(
        text=f"Transcribe this recording. Preferred language hint: {language}.",
        file_contents=[FileContent(content_type=mime_type, file_content_base64=audio_b64)],
    )
    try:
        raw = await chat.send_message(msg)
    except Exception as e:  # noqa
        logger.exception("Gemini transcription failed")
        raise AICallError(str(e))
    try:
        data = _extract_json(raw)
    except AICallError:
        data = {"transcript": raw.strip(), "segments": []}
    data.setdefault("transcript", "")
    data.setdefault("segments", [])
    return data


DOC_SYSTEM = (
    "You are Sage's document intelligence (Gemini multimodal). Read the document image "
    "and extract structured data. Detect the document type from: flight_ticket, train_ticket, "
    "movie_ticket, hotel_booking, bill, invoice, receipt, invitation, medical, insurance, "
    "quotation, contract, property, general. Return STRICT JSON only: "
    "{\"doc_type\": string, \"title\": string, \"fields\": {key: value}, \"full_text\": string, "
    "\"suggestions\": [{\"kind\": \"task|event|reminder\", \"title\": string, \"due_at\": ISO8601 or null, "
    "\"start_at\": ISO8601 or null, \"remind_at\": ISO8601 or null}]}."
)


async def extract_document(image_b64: str, mime_type: str = "image/jpeg") -> dict:
    chat = await _chat(DOC_SYSTEM, multimodal=True)
    if mime_type.startswith("image/"):
        content = ImageContent(image_base64=image_b64)
    else:
        content = FileContent(content_type=mime_type, file_content_base64=image_b64)
    msg = UserMessage(text="Extract structured information from this document.", file_contents=[content])
    try:
        raw = await chat.send_message(msg)
    except Exception as e:  # noqa
        logger.exception("Gemini document extraction failed")
        raise AICallError(str(e))
    data = _extract_json(raw)
    if not isinstance(data, dict):
        data = {"doc_type": "general", "title": "Document", "fields": {}, "full_text": str(data), "suggestions": []}
    data.setdefault("doc_type", "general")
    data.setdefault("title", "Document")
    data.setdefault("fields", {})
    data.setdefault("full_text", "")
    data.setdefault("suggestions", [])
    return data


async def project_summary(name: str, items: list[dict]) -> str:
    system = (
        "You are Sage. Write a concise 'Project Status' summary (2-4 sentences, plain text) "
        "for the project based on its tasks, events, notes and meetings provided as JSON."
    )
    return (await _send_text(system, f"Project: {name}\nItems: {json.dumps(items)[:16000]}")).strip()


async def compose_message(kind: str, recipient: str, intent: str, tone: str = "friendly") -> dict:
    system = (
        "You are Sage composing a short message on the user's behalf. Return STRICT JSON only: "
        "{\"subject\": string, \"body\": string}. For sms/whatsapp keep subject empty and body short."
    )
    prompt = f"Channel: {kind}\nRecipient: {recipient}\nTone: {tone}\nIntent: {intent}"
    data = await _send_json(system, prompt)
    if not isinstance(data, dict):
        data = {"subject": "", "body": str(data)}
    data.setdefault("subject", "")
    data.setdefault("body", "")
    return data


SMART_REMINDER_SYSTEM = (
    "You are Sage's smart-reminder planner. Given an item (task/event) with a deadline, "
    "suggest 2-3 sensible reminder times BEFORE the deadline so the user is well prepared. "
    "Space them out (e.g. a heads-up well in advance, then closer to the deadline). Consider the "
    "nature/effort implied by the title. Never suggest a time after the deadline or in the past. "
    "Return STRICT JSON only: {\"suggestions\": [{\"remind_at\": ISO8601, \"label\": short human phrase "
    "like '1 day before' or 'This evening', \"reason\": one short sentence}]}."
)


async def suggest_reminders(title: str, deadline_iso: str, now_iso: str, kind: str = "task") -> dict:
    prompt = (
        f"Current datetime (ISO): {now_iso}\n"
        f"Item kind: {kind}\nItem title: {title}\nDeadline (ISO): {deadline_iso}\n\n"
        "Suggest the best reminder times before this deadline."
    )
    data = await _send_json(SMART_REMINDER_SYSTEM, prompt)
    if not isinstance(data, dict):
        data = {"suggestions": []}
    data.setdefault("suggestions", [])
    return data
