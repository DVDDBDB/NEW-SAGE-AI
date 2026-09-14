#====================================================================================================
# START - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================

# THIS SECTION CONTAINS CRITICAL TESTING INSTRUCTIONS FOR BOTH AGENTS
# BOTH MAIN_AGENT AND TESTING_AGENT MUST PRESERVE THIS ENTIRE BLOCK

# Communication Protocol:
# If the `testing_agent` is available, main agent should delegate all testing tasks to it.
#
# You have access to a file called `test_result.md`. This file contains the complete testing state
# and history, and is the primary means of communication between main and the testing agent.
#
# Main and testing agents must follow this exact format to maintain testing data. 
# The testing data must be entered in yaml format Below is the data structure:
# 
## user_problem_statement: {problem_statement}
## backend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.py"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## frontend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.js"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## metadata:
##   created_by: "main_agent"
##   version: "1.0"
##   test_sequence: 0
##   run_ui: false
##
## test_plan:
##   current_focus:
##     - "Task name 1"
##     - "Task name 2"
##   stuck_tasks:
##     - "Task name with persistent issues"
##   test_all: false
##   test_priority: "high_first"  # or "sequential" or "stuck_first"
##
## agent_communication:
##     -agent: "main"  # or "testing" or "user"
##     -message: "Communication message between agents"

# Protocol Guidelines for Main agent
#
# 1. Update Test Result File Before Testing:
#    - Main agent must always update the `test_result.md` file before calling the testing agent
#    - Add implementation details to the status_history
#    - Set `needs_retesting` to true for tasks that need testing
#    - Update the `test_plan` section to guide testing priorities
#    - Add a message to `agent_communication` explaining what you've done
#
# 2. Incorporate User Feedback:
#    - When a user provides feedback that something is or isn't working, add this information to the relevant task's status_history
#    - Update the working status based on user feedback
#    - If a user reports an issue with a task that was marked as working, increment the stuck_count
#    - Whenever user reports issue in the app, if we have testing agent and task_result.md file so find the appropriate task for that and append in status_history of that task to contain the user concern and problem as well 
#
# 3. Track Stuck Tasks:
#    - Monitor which tasks have high stuck_count values or where you are fixing same issue again and again, analyze that when you read task_result.md
#    - For persistent issues, use websearch tool to find solutions
#    - Pay special attention to tasks in the stuck_tasks list
#    - When you fix an issue with a stuck task, don't reset the stuck_count until the testing agent confirms it's working
#
# 4. Provide Context to Testing Agent:
#    - When calling the testing agent, provide clear instructions about:
#      - Which tasks need testing (reference the test_plan)
#      - Any authentication details or configuration needed
#      - Specific test scenarios to focus on
#      - Any known issues or edge cases to verify
#
# 5. Call the testing agent with specific instructions referring to test_result.md
#
# IMPORTANT: Main agent must ALWAYS update test_result.md BEFORE calling the testing agent, as it relies on this file to understand what to test next.

#====================================================================================================
# END - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================



#====================================================================================================
# Testing Data - Main Agent and testing sub agent both should log testing data below this section
#====================================================================================================
## Iteration 5 (2026-09-08) — Phases A,B,C,E,F (main agent)
Implemented (needs testing):
- A: Document upload native fix (expo-file-system uploadAsync MULTIPART); planner timezone (record sends local `now`, Gemini returns local-offset ISO); Review edit screen /review/[id] with date/time pickers (full fields incl kind); Inbox Edit button; countdown unchanged (already dynamic).
- B: Calendar Month/Week/Day/Agenda with grid + prev/next/today + dots.
- C: contacts collection + /api/contacts CRUD/import/dedupe/sage_status; /api/invites (WhatsApp link); /api/shares (assign_task/invite_event → friend or WhatsApp invite) + respond accept creates entity in recipient acct; friend block; Contacts library screen; Shares screen; record.tsx friend-share preview cards; Home library adds Contacts/Friends/Shared.
- E: admin Plans tab (create/patch plans, per-plan feature enable+limit, is_active/recommended); dashboard subscription counts; Users temp-premium grant + feature overrides. Entitlement engine already enforces server-side.
- F: transcript shown on record results (true live streaming is native-build only).
Deferred: Phase D (Google sync) — awaiting user OAuth creds.
Test creds: admin@sage.app/SageAdmin2026!, demo@sage.app/Password123. Gemini free-tier: 429 = PASS.

## Iteration 6 (2026-06 fork) — Message-241 frontend wiring + push (main agent)
Backend was already implemented in a prior job (revisions, /contacts/resolve, /meetings|documents/{id}/keep, /friends/request by phone, /register-push, scheduler retention). This iteration wires the FRONTEND and adds push client. No backend code changed.

Implemented (needs testing — FRONTEND focus; backend already green in iter5):
- Editable Everything + version history:
  - New /edit-item?type=task|event|reminder&id=... full editor (title/desc/priority/date pickers/location/people/project/complete-reopen/delete) → PATCH /{tasks|events|reminders}/{id}. library/[type] cards now open it.
  - note/[id] and meeting/[id] and edit-item show <RevisionHistory coll itemId/> reading GET /revisions/{coll}/{id}.
  - meeting/[id]: Edit mode (pencil) to edit title + action_items → PATCH /meetings/{id} (records revision).
- Contact-aware Call/WhatsApp (record.tsx): call/whatsapp actions resolve via GET /contacts/resolve?query&channel; 1 match → tel:/wa.me; multiple → in-screen contact picker overlay (testID contact-picker / picker-<id>); 0 → whatsapp falls to /compose, call → toast.
- 30-day retention + Sharing:
  - document/[id]: retention card + Keep toggle (doc-keep-toggle → POST /documents/{id}/keep), file_deleted state, Share button (doc-share, expo-sharing).
  - meeting/[id]: retention card + Keep toggle (meeting-keep-toggle → POST /meetings/{id}/keep), Share summary (meeting-share, native Share).
  - documents/meetings list show expiry/kept hints.
- Friends by phone (friends.tsx): mode chips (friend-mode-phone/email), phone input (friend-phone) → POST /friends/request {phone}; if not on Sage returns invite → opens WhatsApp.
- Profile phone (settings): profile-name/profile-phone/profile-save → PATCH /auth/me (persists phone; /auth/me returns phone).
- Push (native-only, cannot verify on web/Expo Go): src/push.ts registerForPush → POST /register-push; _layout.tsx module-scope handler+channel, tap handlers, cold-start, denied nudge. app.json expo-notifications plugin added. In preview the key is placeholder so /register-push returns 500 by design — client swallows it.
- Live transcript (native-only): src/speech.ts useLiveTranscription (expo-speech-recognition), shown in record listening phase (testID record-live-transcript); web/Expo Go fall back to backend /ai/transcribe. Cannot verify on web.

Test creds: admin@sage.app/SageAdmin2026!, demo@sage.app/Password123. Gemini free-tier 429 = PASS. Skip native-only (push, live transcript, device contacts). Ignore RN-Web shadow* warnings.

## Iteration 7 (2026-06 fork) — Daily Briefing, Date-aware Ask Sage, Contact delete/hide, Friend deep links (main agent)
Google Contacts import intentionally NOT built this round (user deferred, awaiting OAuth creds). Implemented the other 4:
- **Daily Briefing (deterministic)**: NEW backend GET /api/briefing/day?date&offset (offset = minutes east of UTC). Returns counts + all_day_events, timed_events (chrono), tasks_due (time+priority), overdue, completed; expands recurring (daily/weekday/weekly/monthly/yearly); shared & meeting items included via source. NEW screen app/briefing.tsx (date prev/next/today via briefing-prev/next/today, briefing-counts, sections, tap row briefing-task-<id>/briefing-event-<id> → /edit-item). Linked from Home (briefing-view-day). Auto-refresh via react-query invalidation on edits.
- **Date-aware Ask Sage**: NEW backend POST /api/schedule/query {text,date,offset} → deterministic range parse (today/tomorrow/this week/next 7 days/next week) querying REAL DB; returns days[] with events+tasks grouped, want_tasks/want_events. search.tsx calls it first (testID schedule-results, sched-task-<id>/sched-event-<id>); if not applicable → AI /ai/search fallback. Verified in preview: "What do I have this week?" → grouped results.
- **Contact delete/hide/restore**: DELETE /contacts/{id} → manual soft-deletes; google/device HIDES + writes ignored_contacts (import skips ignored → no reappear). NEW POST /contacts/{id}/restore. list /contacts?hidden=true. contacts.tsx: trash action (contact-remove-<id>) with Alert confirm; "Hidden" filter chip (contacts-filter-hidden) + restore (contact-restore-<id>). Never touches meetings/tasks/events.
- **Friend-request deep links**: NEW GET /api/friends/{id} (request detail, owner-scoped). NEW screen app/friend-request/[id].tsx (fr-accept/fr-decline/fr-block; handles pending/accepted/declined/blocked/invalid/403). Logged-out → _layout saves pendingRoute → login resumes it. friend_request now returns request_id+link and sets notification action_url=/friend-request/{id}; accept notifies BOTH users (push+notification). friends.tsx outgoing pending has share link (friend-share-<id>).

Test creds: admin@sage.app/SageAdmin2026!, demo@sage.app/Password123. TZ offset e.g. 330 (IST) or 0. Gemini 429 = PASS. SKIP native-only (push delivery, live transcript, device-contacts import) and SKIP Google Contacts (not built). Ignore RN-Web shadow* warnings.

## Iteration 8 (2026-06 fork) — Task/Event detail nav, Briefing rewrite, Completed/Past/Overdue logic, overdue/event notifications
Scope: only the 15-point bug batch; no unrelated modules touched.
- NEW backend GET /api/tasks/{id} and GET /api/events/{id} (owner-scoped, include project_name). Task overdue query now excludes cancelled. Event gained `cancelled` field; PATCH events accepts cancelled; PATCH task resets overdue_notified when due_at changes; PATCH event resets event_reminded when reminder_at changes.
- /home rewritten: important_tasks = incomplete & not-cancelled, ranked overdue→due-soon→priority (fixes string-priority sort bug), each carries `overdue` bool; next_event = earliest not-cancelled event whose effective end (end_at or start_at) >= now (past events excluded); overdue count excludes cancelled.
- /ai/briefing rewritten to gather REAL data for the user's local day (offset minutes-east-of-UTC): today events, tasks due later today, overdue tasks, today reminders, bills/payments (keyword scan), shared items, pending reviews count. If nothing → returns exactly "You have no scheduled tasks or events for today." (no AI call). Else Gemini formats a structured actionable briefing (greeting, counts, First Priority, Schedule, Payments, Overdue). BRIEFING_SYSTEM prompt updated to use ONLY provided data.
- scheduler.py: NEW _overdue_tasks (notify once when incomplete task passes due; action_url /task/{id}; flag overdue_notified) and _event_reminders (fire when reminder_at passes, skip already-finished events; action_url /event/{id}; flag event_reminded). Runs every 30s.
- Frontend NEW screens app/task/[id].tsx (Title, Description, Project→/project/{id}, Priority, Due date, Due time, Reminder, Status, Attachments, Assigned, OVERDUE badge, Edit/Mark Complete/Reopen/Delete) and app/event/[id].tsx (fields + Past/Cancelled badge, Edit/Delete/Cancel/Reinstate, Project link).
- Navigation fixes: home important task → /task/{id} (was /(tabs)/projects — the reported bug); home next event → /event/{id}; calendar rows → /task|/event|/edit-item by type; briefing rows & Ask-Sage sched rows → /task|/event; library task/event cards → detail screens.
- library/[type] filters: tasks All/Active/Overdue/Completed, events All/Upcoming/Today/Past/Cancelled; overdue emphasis (red + overdueLabel) and Past label.
- Inbox notifications now navigate to data.action_url on tap (opens exact task/event).
- format.ts: new overdueLabel().

Test creds: admin@sage.app/SageAdmin2026!, demo@sage.app/Password123. Briefing offset e.g. 0 or 330. Gemini 429 = PASS. Push delivery can't run in preview (placeholder key) — verify the in-app NOTIFICATION RECORD is created by the scheduler and its tap opens the task/event; do NOT flag push 500. Scheduler runs every 30s so overdue/event-reminder tests may need up to ~35s wait.
