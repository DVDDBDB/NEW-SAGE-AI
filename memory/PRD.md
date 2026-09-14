# SAGE — Personal AI Assistant · PRD

## Original problem statement
Build a production-ready, AI-first personal assistant "SAGE" across three surfaces
(Mobile, User Web, Super Admin Web) on ONE FastAPI + MongoDB backend, ONE auth
system, ONE subscription/entitlement engine, ONE AI architecture (Google Gemini).
Full spec covers voice orchestration, AI review, projects, tasks, events,
reminders, notes, meetings, documents, AI search, daily briefing, Google/WhatsApp/
SMS/email, friends & sharing, music, subscriptions, entitlements, and a Super Admin
console. See conversation for the complete 41-section master spec.

## User choices (Phase 1)
- Build order: Mobile (Expo) first — shared backend serves web/admin too.
- AI: user-supplied Google Gemini key; default model `gemini-3.6-flash` (configurable in Super Admin).
- Auth: email + password (JWT), roles USER / ADMIN / SUPER_ADMIN.
- Core Phase-1: voice → action planner + tasks/events/reminders + AI review; projects/tasks/calendar/notes; meeting transcription; AI search.
- Design: deep graphite/midnight dark + warm off-white light, subtle sage accent, Manrope. Light/Dark/System.

## Architecture
- Backend: FastAPI (`/app/backend`), modular routers (auth, content, ai, admin, misc),
  centralized `gemini_service.py` (emergentintegrations LlmChat, Gemini provider),
  `entitlements.py` (hasFeature + usage quotas), `review_engine.py` (AI→Review→entity),
  `scheduler.py` (30s loop auto-approving PENDING_REVIEW), `seed.py` (super admin, plans, features, app config).
- DB: MongoDB (motor). UUID-string ids stored as `_id`; BaseDocument to_mongo/from_mongo; soft deletes (`deleted_at`).
- Frontend: Expo Router (`/app/frontend/app`), theme tokens in `src/theme.ts` (light+dark, Manrope),
  shared UI kit (`src/ui`), auth context (`src/auth.tsx`), API client (`src/api.ts`),
  react-query for all server data, react-native-keyboard-controller for forms.
- Gemini key lives only in backend `.env` (never in client or Admin UI). AI status surfaces as configured/not_configured only.

## User personas
- Individual (USER): captures voice/notes/docs, organizes with projects, reviews AI suggestions.
- SUPER_ADMIN: manages users, plans, features, AI config, monitors usage & system health.

## Core requirements (static)
One backend, one DB, one auth, one entitlement engine, one Gemini AI service.
AI outputs go through Review (never silently perform destructive actions).
Enforce roles + quotas server-side. Never fake AI results when unconfigured.

## Implemented (2026-09-07)
- Auth: signup, login, me, settings, forgot/reset password, logout, data export, account soft-delete; JWT + bcrypt; seeded SUPER_ADMIN; role enforcement (USER→admin = 403). [tested]
- Projects/Tasks/Events/Reminders/Notes: full CRUD, owner-scoped, soft delete, project detail aggregate, task complete/reopen, overdue filter. [tested]
- Gemini AI service: action planner (multi-action), AI search (answer+citations over user data), daily briefing, meeting summary, note summary/rewrite/extract, document extraction, audio transcription, project summary, message compose. Model configurable. [tested live]
- AI Review system: PENDING_REVIEW / NEEDS_ATTENTION (unclear date/time/person/low-confidence), approve→creates real entity, reject, approve-batch; backend scheduler auto-approves after per-user delay (Off/30m/1h/2h/4h/12h/24h). [tested]
- Entitlement/subscription engine: feature registry + kill switches, plans (Free/Plus/Pro, admin-editable), per-feature usage limits, monthly usage metering, server-side gating. [tested]
- Meetings (record + transcribe + AI summary/decisions/key points/action items + suggested reviews), Documents (scan via camera/gallery → Gemini extraction → structured fields + suggested reviews), Notes (editor + AI actions). [tested]
- Sage Friends (request/accept/decline/remove) minimal. [tested]
- Super Admin console: dashboard, AI config (kill switch, model, thresholds), users (activate/deactivate, plan change), features, system status, audit logs. [tested]
- Mobile UI: Home (orb, briefing, quick actions, next event, important tasks, reviews banner, suggestions), Projects, Calendar (agenda + filter chips), Inbox (review triage + notifications), Record (voice+text→planner→approval), Ask Sage search, Settings (theme/review/voice/AI/library/privacy), Subscription. Manrope + Ionicons + premium sage/graphite theme, light/dark/system. [tested]

### Iteration 2 (2026-09-07)
- **Bug fix — voice recording**: added `src/audio.ts` — iOS now records audio (`setAudioModeAsync({allowsRecording:true})`) and native base64 is read via expo-file-system (not fetch); native mime `audio/mp4`. Applied to Record + Meeting recorder. Real mic capture is native-only (Expo Go/device). [tested: UI + graceful handling; capture is device-only]
- **Send Message (compose)**: `/compose` modal + Home quick action. Channel WhatsApp/SMS/Email, AI-drafts message via `/api/ai/compose`, user edits, then opens the native composer prefilled (never auto-sends). [tested]
- **Meeting Follow-ups**: `POST /api/meetings/{id}/create-followups` turns action items into Tasks in one tap (idempotent); button on meeting detail. [tested]
- **Rate-limit handling**: Gemini 429/RESOURCE_EXHAUSTED now maps to a clean HTTP 429 with a friendly message. NOTE: the connected Gemini key is FREE-tier (~20 req/day) — enable billing for sustained AI use.
- **Google Calendar sync**: playbook obtained; awaiting user's Google OAuth Web client credentials to implement (Phase 2).

### Iteration 3 (2026-09-07) — Automatic AI assistant upgrade
- **Unified intent engine** (`/ai/plan`): one recording/typed instruction → MULTIPLE actions. Persisted (task/event/reminder/note/project) → editable review items; immediate (search/whatsapp/email/call/music/complete_task) → action cards. Confidence HIGH/MEDIUM/LOW (LOW → Needs attention). [tested]
- **No 'Ask Sage' step**: Record screen rewritten to auto listen → (auto-stop on pause via mic metering VAD, sensitivity fast/normal/relaxed) → transcribe → classify → results. Typed fallback auto-submits. Mic capture is native-only. [tested typed path]
- **Editable approval**: every AI item editable (title/priority/when/project) before Approve; per-item + Approve All / Discard. `/reviews/{id}/approve` accepts edits incl project_id. [tested]
- **Approval-timer fix**: Inbox shows live "Auto-adds in Xh Ym" countdown from created_at + review duration (backend scheduler already dynamic). [tested]
- **Actions**: WhatsApp/Email → prefilled compose (never auto-send); Call → tel: (needs spoken number; device-contacts not integrated); Music → YouTube Music search; Search → Ask Sage auto-run; complete_task executed server-side. [tested]
- **Home Library**: tiles for Tasks/Events/Reminders/Notes/Meetings/Documents/Projects + generic `/library/[type]`. [tested]
- **Meeting AI**: transcript+summary+decisions+key points+risks+questions+action items + suggested tasks/events/reminders (reviews) + one-tap follow-ups (prior iter). [tested]
- Deferred (need credentials/large): Google Calendar/Tasks/Contacts sync (OAuth creds), Gmail send, true Gemini live-streaming transcription (native/websocket), Document original-file storage + semantic/vector search (Object Storage), device Contacts resolution for Call/WhatsApp-by-name, AI personalization learning, YouTube Music direct playback control.

## Integrations
- Working: Google Gemini (user key, gemini-3.6-flash) — planner, search, briefing, summaries, extraction.
- Configuration Required: Google OAuth (Calendar/Tasks/Contacts), RevenueCat/store subscriptions, email delivery (forgot-password currently returns reset token in-body until wired), push notifications.

## Backlog (prioritized)
- P0: Google OAuth two-way sync (Calendar/Tasks/Contacts); email provider (Resend) so forgot-password stops returning token; gate reset_token behind env flag.
- P1: RevenueCat subscriptions (Android/iOS), real live-streaming Gemini transcription on native build, WhatsApp/SMS/Email deep-link compose flows in UI, shared tasks/events/notes acceptance flows, proactive AI suggestions generation job, vector/semantic search.
- P2: Web + Super Admin as dedicated responsive web layouts, "Okay Sage" wake mode (Android)/Siri intents (iOS), music (YouTube) links, personalization learning, notification preferences UI, multi-page document scan + original file storage (Object Storage), recurrence engine, day/week/month calendar grids.

## Mobile limitations / platform notes
- Live streaming transcription, background audio, and true wake-word require a native dev build (not Expo Go / web).
- Web preview shows RN-Web-only console warnings (shadow*, etc.) — cosmetic, native styling is correct.

## Production blockers
- forgot-password returns reset token in response until an email provider is configured (gate/remove for prod).
- Subscriptions require store product configuration (no live billing yet).
- Google integrations require OAuth client credentials.

### Iteration 5 (2026-09-08) — Phases A/B/C/E/F
- **A — Bug fixes**: Document upload rewritten to `expo-file-system` uploadAsync MULTIPART on native (fixes "Unsupported FormDataPart"); web keeps fetch+Blob. Planner timezone: Record sends local `now` (with offset) and Gemini returns local-offset ISO (no more UTC drift on "tomorrow 4 PM"). New `/review/[id]` full editor with real date & time pickers (`@react-native-community/datetimepicker`, cross-platform via `src/ui/datetime.tsx`) — edit Type/Title/Description/Date/Time/End/Reminder/Location/Contact/People/Priority/Project then Approve/Reject; Inbox gets an Edit button. Countdown already dynamic (created_at + review minutes). [tested]
- **B — Calendar**: Month grid (7-col, weekday headers, per-day dots for events/tasks/reminders) + Week + Day + Agenda, with prev/next/Today and month label; tap a day to see its items. [tested]
- **C — Contacts/Friends/AI sharing**: `contacts` collection + `/api/contacts` CRUD/import(dedupe)/sage_status; `/api/invites` (WhatsApp deep link via WEB_APP_URL); `/api/shares` assign_task/invite_event → Sage friend (accept creates entity in recipient acct) or WhatsApp invite for non-Sage; friend block; server-side owner scoping. Screens: Contacts library (search/filter/import/add/actions/invite), Shares (incoming/outgoing accept/decline/maybe/complete), record.tsx friend-share preview cards ("Ask Pranali to…"). Home library adds Contacts/Friends/Shared. Device-contacts import = native-only. [tested]
- **E — Subscription Admin**: Admin Plans tab (create/patch plans, per-plan feature enable + usage limit, is_active/recommended); dashboard paid/free/temp-premium counts; Users temp-premium grant + per-feature overrides. Entitlement engine enforces server-side (kill switch, plan feature, monthly quota, override, temp-premium). [tested]
- **F — Transcript**: recognized/typed command shown on Record results. True live-streaming transcription is native-build only (documented). [tested]
- **Fix**: MongoDB client now `tz_aware=True` + `_as_utc()` guards in entitlements — resolves offset-naive vs aware 500 that hit AI endpoints once a user had temp_premium.
- **Deferred**: Phase D (Google Calendar/Tasks/Contacts two-way sync) — awaiting user's Google OAuth Web client credentials.

## Next tasks
Google Calendar OAuth sync → email provider → RevenueCat → dedicated web/admin layouts.

### Iteration 4 (2026-09-07) — Smart Reminders + Document Storage + Diarized Meetings
- **Smart Reminders** (`POST /ai/suggest-reminder`): given a task/event title + deadline, Gemini suggests up to 3 well-spaced reminder times BEFORE the deadline (each with label + reason). Backend filters out past/after-deadline suggestions. Wired into Add Task/Event ("Suggest best time" ✨ → tappable suggestion rows → sets reminder_at). [tested]
- **Document AI & Storage** (Emergent managed Object Storage): new `backend/storage.py` (init/put/get via `EMERGENT_LLM_KEY`), `POST /documents/upload` (multipart image/PDF → stores original in Object Storage → Gemini extraction → Document with storage_path/mime_type/file_name/size + reviews). File served via `GET /files/{path}` (auth via Bearer header OR `?token=` for web `<img>`), owner-scoped (cross-user → 404). Frontend: document-scan now has Camera/Gallery/Files(PDF) upload; new `/document/[id]` detail screen shows stored file + extracted fields + full text; documents list navigates to detail; delete. Files stored even if Gemini is rate-limited (soft ai_error). [tested]
- **Expanded Meeting AI**: meeting detail now renders the diarized transcript (speaker-labelled segments + timestamps + colored dots + "Diarized" badge) when segments exist, else plain transcript. Decisions/key points/questions/risks/action items already surfaced. [tested]
- Integrations: added `EMERGENT_LLM_KEY` to backend `.env` for Object Storage (never exposed to client). Gemini key unchanged (user free-tier).

### Iteration 6 (2026-06 fork) — Message-241 frontend wiring + push/live-transcript client
Backend for these landed in a prior job; this iteration wired the frontend (no backend code changed) and added the push + live-transcription clients. All web-testable flows PASS (testing agent iteration_6, zero bugs).
- **Editable Everything + version history**: new `/edit-item?type=task|event|reminder&id=` full editor (title/desc/priority/date-time pickers/location/people/project/complete-reopen/delete) → PATCH content endpoints; `library/[type]` cards open it. `RevisionHistory` component (GET `/revisions/{coll}/{id}`) shown on edit-item, note editor, and meeting detail. Meeting detail gained an Edit mode (title + action items) → PATCH `/meetings/{id}` (records revision).
- **Contact-aware Call/WhatsApp**: `record.tsx` resolves call/whatsapp actions via GET `/contacts/resolve` — 1 match auto-opens tel:/wa.me, multiple shows an in-screen picker overlay, none falls back to compose (WhatsApp) / toast (call).
- **30-day retention + Sharing**: `document/[id]` & `meeting/[id]` show a retention card + "Keep saved" Switch (POST `/{documents|meetings}/{id}/keep`), `file_deleted` states, and a native Share button (`expo-sharing` for files, RN `Share` for meeting summary). Docs/Meetings lists show expiry/kept hints.
- **Friends by phone**: `friends.tsx` phone/email mode toggle; phone add → POST `/friends/request {phone}` (invite link + WhatsApp when not on Sage).
- **Profile phone**: Settings → editable name/phone → PATCH `/auth/me`.
- **Push (native build only)**: `src/push.ts` registerForPush → POST `/register-push`; `_layout.tsx` module-scope handler + Android channel + tap/cold-start handlers + denied weekly nudge; `expo-notifications` plugin added to app.json. In preview the key is a placeholder so `/register-push` returns 500 by design and the client swallows it. **Android needs a `google-services.json` from Firebase (user to provide) before generating the Android build.**
- **Live transcript (native build only)**: `src/speech.ts` `useLiveTranscription` (`expo-speech-recognition`) renders live words during recording; web/Expo Go fall back to backend `/ai/transcribe`.
- **Deferred/backlog unchanged**: Google Calendar/Tasks/Contacts sync (needs user OAuth creds), email provider for forgot-password, shadow*→boxShadow cleanup, doc auto-filing, weekly-ahead brief.

### Iteration 7 (2026-06 fork) — Daily Briefing · Date-aware Ask Sage · Contact delete/hide · Friend deep links
Backend 14/14 tests PASS; frontend verified. (Google Contacts import deferred — awaiting user's Google OAuth Client ID/Secret; the redirect URI to register is `${BACKEND}/api/oauth/google/callback`.)
- **Daily Briefing** (`routes_briefing.py` → `GET /api/briefing/day?date&offset`): deterministic, timezone-aware day view — counts, all-day, timed (chronological), tasks due (time+priority), Overdue + Completed sections, recurring expansion (daily/weekday/weekly/monthly/yearly), shared & meeting items tagged. New screen `app/briefing.tsx` with date nav + tap-to-edit; linked from Home; auto-refreshes via react-query invalidation.
- **Date-aware Ask Sage** (`POST /api/schedule/query`): deterministic range parsing (today/tomorrow/this week/next 7 days/next week) over the real DB, grouped Tasks/Events by date, clickable to edit; falls back to AI `/ai/search` for non-date questions. Wired in `search.tsx`.
- **Contact delete/hide/restore**: `DELETE /contacts/{id}` soft-deletes manual contacts but HIDES google/device ones and records them in `ignored_contacts` so re-import skips them; `POST /contacts/{id}/restore`; `?hidden=true` list. `contacts.tsx` adds remove (with confirm — Alert on native, `window.confirm` on web) + Hidden filter + restore. Never touches meetings/tasks/events.
- **Friend-request deep links**: `GET /api/friends/{id}` + screen `app/friend-request/[id].tsx` (accept/decline/block, handles pending/accepted/declined/blocked/invalid/403); logged-out → `_layout` saves `pendingRoute` → login resumes it; request creation returns a shareable link and sets the notification `action_url`; accept now notifies BOTH users. Universal (https) links need Publish + native build with associated domains; custom-scheme + web fallback work now.

### Backlog / not yet built
- Google Contacts import (backend OAuth + People API + Settings UI) — BLOCKED on user's Google OAuth Client ID & Secret (Web app client; redirect `${BACKEND}/api/oauth/google/callback`; scope contacts.readonly).
- Google Calendar/Tasks two-way sync, email provider for forgot-password, shadow*→boxShadow cleanup.

### Iteration 8 (2026-06 fork) — Task/Event detail nav · Briefing rewrite · Completed/Past/Overdue · Notifications
Verified by testing agent (11/11 backend + frontend, zero bugs).
- Task/Event detail: NEW /task/[id] & /event/[id] screens (all fields, Edit/Complete/Reopen/Delete, Project link → /project/[id], OVERDUE/Past/Cancelled badges). Backend GET /tasks/{id}, /events/{id}. Fixed reported bug: Home important task opened Projects → now opens the exact Task. Event cards everywhere (Home Next event, Calendar, Ask Sage, Briefing, Library) open the exact Event.
- Generate Briefing: now collects the user's REAL local-day data (events, tasks due, overdue, reminders, bills/payments, shared, pending reviews) then Gemini formats a structured actionable briefing; empty day → "You have no scheduled tasks or events for today." (no AI call).
- Completed tasks: leave Home/Active/Overdue instantly, move to Library→Tasks→Completed (completed_at stored), Reopen restores. Home ranking fixed (overdue→due-soon→priority; never completed/cancelled).
- Past/Cancelled events: excluded from Home Next event & Upcoming; Library→Events has Upcoming/Today/Past/Cancelled filters; event Cancel/Reinstate.
- Overdue: 'Overdue by X' on Home, Task Detail and Library; scheduler creates task_overdue (action_url /task/{id}) and event_reminder (action_url /event/{id}) notifications every 30s (idempotent via flags; re-armed on due/reminder change). Inbox notification tap opens the exact task/event.
