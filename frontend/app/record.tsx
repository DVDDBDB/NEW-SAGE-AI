import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { RecordingPresets, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import * as Haptics from "expo-haptics";
import dayjs from "dayjs";
import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/src/api";
import { ensureRecordingReady, readAudioAsBase64 } from "@/src/audio";
import { useAuth } from "@/src/auth";
import { calendarLabel, quickWhen } from "@/src/format";
import { useLiveTranscription } from "@/src/speech";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Body, Button, Input, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { VoiceOrb } from "@/src/ui/orb";
import { useToast } from "@/src/ui/toast";

type Phase = "listening" | "processing" | "results";

const KIND_ICON: Record<string, IoniconName> = {
  task: "checkbox", event: "calendar", reminder: "alarm", note: "create", project: "albums",
};
const ACTION_META: Record<string, { icon: IoniconName; label: string }> = {
  search: { icon: "search", label: "Search" },
  whatsapp: { icon: "logo-whatsapp", label: "WhatsApp" },
  email: { icon: "mail", label: "Email" },
  call: { icon: "call", label: "Call" },
  music: { icon: "musical-notes", label: "Play music" },
  complete_task: { icon: "checkmark-done", label: "Complete task" },
  modify_task: { icon: "create", label: "Modify task" },
  reschedule_event: { icon: "calendar", label: "Reschedule" },
  assign_task: { icon: "person-add", label: "Task for friend" },
  invite_event: { icon: "people", label: "Invite to event" },
};
const SENS: Record<string, number> = { fast: 900, normal: 1500, relaxed: 2600 };
const WHENS: { key: Parameters<typeof quickWhen>[0]; label: string }[] = [
  { key: "in_2_hours", label: "In 2h" },
  { key: "today_evening", label: "Today 6pm" },
  { key: "tomorrow_morning", label: "Tmrw 9am" },
  { key: "tomorrow_evening", label: "Tmrw 6pm" },
  { key: "next_week", label: "Next week" },
];
const PRIORITIES = ["low", "medium", "high", "urgent"];

export default function Record() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();

  const settings = user?.settings ?? {};
  const autoStop = settings.auto_stop !== false;
  const silenceMs = SENS[settings.auto_stop_sensitivity as string] ?? SENS.normal;
  const liveEnabled = settings.live_transcript !== false;
  const live = useLiveTranscription(settings.voice_language as string);
  const [picker, setPicker] = useState<{ action: any; kind: "call" | "whatsapp"; matches: any[] } | null>(null);

  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const state = useAudioRecorderState(recorder, 150);

  const [phase, setPhase] = useState<Phase>("listening");
  const [text, setText] = useState("");
  const [summary, setSummary] = useState("");
  const [reviews, setReviews] = useState<any[]>([]);
  const [actions, setActions] = useState<any[]>([]);
  const [edits, setEdits] = useState<Record<string, any>>({});
  const [shareState, setShareState] = useState<Record<string, any>>({});
  const [sentShares, setSentShares] = useState<Record<string, string>>({});
  const startedAt = useRef(0);
  const hasSpoken = useRef(false);
  const lastLoud = useRef(0);
  const stopping = useRef(false);
  const phaseRef = useRef<Phase>("listening");
  phaseRef.current = phase;

  const { data: projects } = useQuery<any[]>({ queryKey: ["projects"], queryFn: () => api.get("/projects") });

  // Auto-start listening on open.
  useEffect(() => {
    startListening();
    return () => {
      recorder.stop().catch(() => {});
      live.stop().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Voice-activity auto-stop.
  useEffect(() => {
    if (phaseRef.current !== "listening" || !autoStop) return;
    const m = state.metering ?? -60;
    const dur = state.durationMillis ?? 0;
    const now = Date.now();
    if (m > -30) { hasSpoken.current = true; lastLoud.current = now; }
    if (hasSpoken.current && dur > 900 && now - lastLoud.current > silenceMs) finishListening();
    else if (dur > 25000) finishListening();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.metering, state.durationMillis]);

  const startListening = async () => {
    stopping.current = false;
    hasSpoken.current = false;
    lastLoud.current = Date.now();
    const ready = await ensureRecordingReady();
    if (!ready.ok) {
      toast.show(ready.blocked ? "Microphone is blocked. Enable it in Settings." : "Type your command below", "info");
      return;
    }
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAt.current = Date.now();
      setPhase("listening");
      if (liveEnabled && live.supported) live.start().catch(() => {});
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    } catch {
      toast.show("Type your command below", "info");
    }
  };

  const finishListening = async () => {
    if (stopping.current) return;
    stopping.current = true;
    setPhase("processing");
    try {
      await recorder.stop();
    } catch {
      /* ignore */
    }
    let sttText = "";
    if (liveEnabled && live.supported) {
      try {
        sttText = await live.stop();
      } catch {
        sttText = "";
      }
    }
    if (sttText) return process(sttText);
    try {
      const uri = recorder.uri;
      if (!uri) return process("");
      const seconds = Math.round((Date.now() - startedAt.current) / 1000);
      const { base64, mime } = await readAudioAsBase64(uri);
      if (!base64) return process("");
      const res = await api.post<{ transcript: string }>("/ai/transcribe", {
        audio_base64: base64, mime_type: mime, duration_seconds: seconds,
      });
      process(res.transcript || "");
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Couldn't transcribe — type instead", "error");
      setPhase("listening");
      stopping.current = false;
    }
  };

  const process = async (spoken: string) => {
    const command = (spoken || text).trim();
    if (!command) {
      toast.show("No command detected — please type it", "info");
      setPhase("listening");
      stopping.current = false;
      return;
    }
    setText(command);
    setPhase("processing");
    try {
      const res = await api.post<{ summary: string; reviews: any[]; actions: any[] }>("/ai/plan", { text: command, now: dayjs().format() });
      setSummary(res.summary || "");
      setReviews(res.reviews || []);
      setActions(res.actions || []);
      setPhase("results");
      if ((res.reviews?.length ?? 0) === 0 && (res.actions?.length ?? 0) === 0) toast.show("Sage didn't detect an action", "info");
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Sage could not process that", "error");
      setPhase("listening");
      stopping.current = false;
    }
  };

  const submitTyped = async () => {
    if (!text.trim()) return;
    try { await recorder.stop(); } catch { /* ignore */ }
    live.stop().catch(() => {});
    process(text);
  };

  const patch = (id: string, key: string, value: any) => setEdits((c) => ({ ...c, [id]: { ...c[id], [key]: value } }));

  const buildPayload = (r: any) => {
    const e = edits[r.id] ?? {};
    const p: any = {};
    if (e.title != null) p.title = e.title;
    if (e.priority) p.priority = e.priority;
    if ("project_id" in e) p.project_id = e.project_id;
    if (e.whenKey) {
      const iso = quickWhen(e.whenKey);
      if (r.kind === "task") p.due_at = iso;
      else if (r.kind === "event") p.start_at = iso;
      else p.remind_at = iso;
    }
    return p;
  };

  const approveOne = (r: any) => api.post(`/reviews/${r.id}/approve`, buildPayload(r));

  const finalize = async (mode: "all" | "reject") => {
    const pending = reviews.filter((r) => r.status !== "APPROVED" && r.status !== "REJECTED");
    try {
      if (mode === "reject") {
        await Promise.all(pending.map((r) => api.post(`/reviews/${r.id}/reject`)));
      } else {
        await Promise.all(pending.map((r) => approveOne(r)));
        toast.show(`Added ${pending.length} item(s)`, "success");
      }
      qc.invalidateQueries();
      setReviews((cur) => cur.map((r) => ({ ...r, status: mode === "all" ? "APPROVED" : "REJECTED" })));
      if (actions.length === 0) router.back();
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Action failed", "error");
    }
  };

  const openCall = (phone: string) =>
    Linking.openURL(`tel:${String(phone).replace(/[^\d+]/g, "")}`).catch(() => toast.show("Cannot open dialer", "error"));
  const openWhatsApp = (phone: string, message?: string) => {
    const num = String(phone).replace(/[^\d]/g, "");
    const url = `https://wa.me/${num}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
    Linking.openURL(url).catch(() => toast.show("Cannot open WhatsApp", "error"));
  };

  const handleContactAction = async (a: any, kind: "call" | "whatsapp") => {
    const rawPhone = String(a.phone || "").replace(/[^\d+]/g, "");
    if (rawPhone) {
      kind === "call" ? openCall(rawPhone) : openWhatsApp(rawPhone, a.message);
      return;
    }
    const query = String(a.contact || a.recipients?.[0] || "").trim();
    if (!query) {
      if (kind === "whatsapp") router.push(`/compose?channel=whatsapp&recipient=&body=${encodeURIComponent(a.message || "")}`);
      else toast.show("Who should I call? Add a name or number.", "info");
      return;
    }
    let matches: any[] = [];
    try {
      const res = await api.get<{ matches: any[] }>(`/contacts/resolve?query=${encodeURIComponent(query)}&channel=${kind}`);
      matches = (res.matches || []).filter((m) => m.phone);
    } catch {
      matches = [];
    }
    if (matches.length === 1) {
      kind === "call" ? openCall(matches[0].phone) : openWhatsApp(matches[0].phone, a.message);
    } else if (matches.length > 1) {
      setPicker({ action: a, kind, matches });
    } else if (kind === "whatsapp") {
      router.push(`/compose?channel=whatsapp&recipient=${encodeURIComponent(query)}&body=${encodeURIComponent(a.message || "")}`);
    } else {
      toast.show(`No number saved for ${query}. Add them in Contacts to call by name.`, "info");
    }
  };

  const executeAction = (a: any) => {
    const enc = encodeURIComponent;
    if (a.intent === "search") return router.replace(`/search?q=${enc(a.query || a.title || "")}`);
    if (a.intent === "whatsapp") return handleContactAction(a, "whatsapp");
    if (a.intent === "email") return router.push(`/compose?channel=email&recipient=${enc(a.contact || "")}&subject=${enc(a.subject || "")}&body=${enc(a.message || "")}`);
    if (a.intent === "call") return handleContactAction(a, "call");
    if (a.intent === "music") {
      const q = enc(a.music_query || a.title || "");
      Linking.openURL(`https://music.youtube.com/search?q=${q}`).catch(() => toast.show("Cannot open music", "error"));
      return;
    }
    toast.show("Open the relevant tab to finish this", "info");
  };

  const pickContact = (m: any) => {
    if (!picker) return;
    picker.kind === "call" ? openCall(m.phone) : openWhatsApp(m.phone, picker.action?.message);
    setPicker(null);
  };

  const sendShare = async (a: any) => {
    const st = shareState[a.id] ?? {};
    const type = a.intent === "assign_task" ? "task" : "event";
    const name = (st.recipient ?? (a.recipients?.[0] || a.contact || "")).trim();
    if (!name) { toast.show("Add who this is for", "info"); return; }
    const payload: any = { title: (st.title ?? a.title) || "Untitled", description: a.description || "" };
    if (type === "task") { payload.due_at = a.due_at || null; payload.priority = a.priority || "medium"; }
    else { payload.start_at = a.start_at || null; payload.end_at = a.end_at || null; payload.location = a.location || ""; payload.remind_at = a.remind_at || null; }
    try {
      const res = await api.post<any>("/shares", { type, recipient: { name }, payload });
      if (res.whatsapp) {
        setSentShares((c) => ({ ...c, [a.id]: "invite" }));
        Linking.openURL(`https://wa.me/?text=${encodeURIComponent(res.whatsapp.text)}`).catch(() => Share.share({ message: res.whatsapp.text }));
        toast.show(`${name} isn't on Sage yet — opening WhatsApp invite`, "info");
      } else {
        setSentShares((c) => ({ ...c, [a.id]: "sent" }));
        toast.show(`Sent to ${name}`, "success");
      }
      qc.invalidateQueries({ queryKey: ["shares"] });
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Failed to send", "error");
    }
  };

  const whenLabel = (p: any) => calendarLabel(p.due_at || p.start_at || p.remind_at);
  const level = Math.max(0, Math.min(1, ((state.metering ?? -60) + 60) / 45));

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <Text style={s.title}>Sage</Text>
        <Pressable testID="record-close" onPress={() => router.back()} hitSlop={10} style={s.close}>
          <Icon name="close" size={22} color={colors.onSurface} />
        </Pressable>
      </View>

      {phase !== "results" ? (
        <>
          <ScrollView contentContainerStyle={{ padding: spacing.lg, alignItems: "center", flexGrow: 1, justifyContent: "center" }} keyboardShouldPersistTaps="handled">
            <View style={{ alignItems: "center", gap: 10 }}>
              <VoiceOrb testID="record-orb" size={190} active={phase === "listening"} icon={phase === "listening" ? "stop" : "sparkles"} onPress={phase === "listening" ? finishListening : undefined} />
              <Text style={s.orbLabel}>
                {phase === "processing" ? "Understanding your command…" : "Listening… speak now, I'll stop automatically"}
              </Text>
              {phase === "listening" ? (
                <View style={s.levelTrack}>
                  <View style={[s.levelFill, { width: `${Math.round(level * 100)}%`, backgroundColor: colors.brandPrimary }]} />
                </View>
              ) : null}
              {live.supported && live.transcript ? (
                <View style={s.liveBox} testID="record-live-transcript">
                  <Muted style={{ fontSize: 11, letterSpacing: 0.5 }}>LIVE</Muted>
                  <Body style={{ marginTop: 4, fontSize: 15, textAlign: "center" }}>{live.transcript}</Body>
                </View>
              ) : null}
            </View>
          </ScrollView>
          <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
            <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md, gap: spacing.sm }]}>
              <View style={{ flexDirection: "row", gap: spacing.sm, alignItems: "flex-end" }}>
                <View style={{ flex: 1 }}>
                  <Input testID="record-text-input" value={text} onChangeText={setText} placeholder="…or type your command" onSubmitEditing={submitTyped} returnKeyType="go" />
                </View>
                <Button testID="record-send" title="" icon="arrow-up" onPress={submitTyped} loading={phase === "processing"} style={{ width: 56, paddingHorizontal: 0 }} />
              </View>
              {phase === "listening" ? (
                <Button testID="record-stop" title="Stop & process" variant="secondary" icon="stop" onPress={finishListening} />
              ) : null}
            </View>
          </KeyboardStickyView>
        </>
      ) : (
        <>
          <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }} keyboardShouldPersistTaps="handled">
            {text ? (
              <View style={s.transcript} testID="record-transcript">
                <Muted style={{ fontSize: 11, letterSpacing: 0.5 }}>TRANSCRIPT</Muted>
                <Body style={{ marginTop: 4, fontSize: 14 }}>{text}</Body>
              </View>
            ) : null}
            {summary ? (
              <View style={[s.summary, { backgroundColor: colors.brandTertiary }]}>
                <Icon name="sparkles" size={16} color={colors.onBrandTertiary} />
                <Body style={{ flex: 1, color: colors.onBrandTertiary, fontSize: 14 }}>{summary}</Body>
              </View>
            ) : null}

            {reviews.length ? <Text style={s.proposedTitle}>Review & approve ({reviews.length})</Text> : null}
            {reviews.map((r) => {
              const done = r.status === "APPROVED";
              const rejected = r.status === "REJECTED";
              const e = edits[r.id] ?? {};
              const expanded = !!e._open;
              return (
                <View key={r.id} testID={`plan-item-${r.id}`} style={[s.item, { borderColor: done ? colors.success : r.status === "NEEDS_ATTENTION" ? colors.error : colors.border, opacity: rejected ? 0.5 : 1 }]}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <View style={[s.kind, { backgroundColor: colors.surfaceTertiary }]}>
                      <Icon name={KIND_ICON[r.kind] ?? "sparkles"} size={18} color={colors.brandPrimary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.itemTitle} numberOfLines={2}>{e.title ?? r.title}</Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                        <Text style={s.kindTag}>{r.kind}</Text>
                        {whenLabel({ ...r.payload, ...buildPayload(r) }) ? <Muted style={{ fontSize: 12 }}>· {whenLabel({ ...r.payload, ...buildPayload(r) })}</Muted> : null}
                        {r.status === "NEEDS_ATTENTION" ? <Badge label="Needs attention" tone="error" /> : null}
                        {done ? <Badge label="Added" tone="success" /> : null}
                        {rejected ? <Badge label="Rejected" tone="neutral" /> : null}
                      </View>
                    </View>
                    {!done && !rejected ? (
                      <Pressable testID={`plan-edit-${r.id}`} onPress={() => patch(r.id, "_open", !expanded)} hitSlop={8}>
                        <Icon name={expanded ? "chevron-up" : "create-outline"} size={20} color={colors.muted} />
                      </Pressable>
                    ) : null}
                  </View>

                  {expanded && !done && !rejected ? (
                    <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
                      <Input testID={`edit-title-${r.id}`} label="Title" value={e.title ?? r.title} onChangeText={(v) => patch(r.id, "title", v)} />
                      {r.kind === "task" ? (
                        <View style={{ gap: 6 }}>
                          <Text style={s.fieldLabel}>Priority</Text>
                          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                            {PRIORITIES.map((p) => {
                              const active = (e.priority ?? r.payload?.priority ?? "medium") === p;
                              return <Chip key={p} label={p} active={active} onPress={() => patch(r.id, "priority", p)} />;
                            })}
                          </View>
                        </View>
                      ) : null}
                      <View style={{ gap: 6 }}>
                        <Text style={s.fieldLabel}>When</Text>
                        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                          {WHENS.map((w) => <Chip key={w.key} label={w.label} active={e.whenKey === w.key} onPress={() => patch(r.id, "whenKey", e.whenKey === w.key ? undefined : w.key)} />)}
                        </View>
                      </View>
                      {projects && projects.length ? (
                        <View style={{ gap: 6 }}>
                          <Text style={s.fieldLabel}>Project</Text>
                          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                            <Chip label="None" active={("project_id" in e ? e.project_id : r.project_id) == null} onPress={() => patch(r.id, "project_id", null)} />
                            {projects.map((p) => <Chip key={p.id} label={p.name} active={("project_id" in e ? e.project_id : r.project_id) === p.id} onPress={() => patch(r.id, "project_id", p.id)} />)}
                          </View>
                        </View>
                      ) : null}
                      <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: 4 }}>
                        <Button testID={`plan-reject-${r.id}`} title="Reject" variant="secondary" onPress={() => api.post(`/reviews/${r.id}/reject`).then(() => setReviews((cur) => cur.map((x) => x.id === r.id ? { ...x, status: "REJECTED" } : x)))} style={{ flex: 1 }} />
                        <Button testID={`plan-approve-${r.id}`} title="Approve" onPress={() => approveOne(r).then(() => { qc.invalidateQueries(); setReviews((cur) => cur.map((x) => x.id === r.id ? { ...x, status: "APPROVED" } : x)); toast.show("Approved", "success"); })} style={{ flex: 1 }} />
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}

            {actions.filter((a) => a.intent === "assign_task" || a.intent === "invite_event").length ? (
              <Text style={s.proposedTitle}>For your friends</Text>
            ) : null}
            {actions.filter((a) => a.intent === "assign_task" || a.intent === "invite_event").map((a) => {
              const st = shareState[a.id] ?? {};
              const isTask = a.intent === "assign_task";
              const sent = sentShares[a.id];
              const recipient = st.recipient ?? (a.recipients?.[0] || a.contact || "");
              const setSt = (k: string, v: any) => setShareState((c) => ({ ...c, [a.id]: { ...c[a.id], [k]: v } }));
              return (
                <View key={a.id} testID={`share-card-${a.intent}`} style={[s.item, { borderColor: sent ? colors.success : colors.border }]}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <View style={[s.kind, { backgroundColor: colors.surfaceTertiary }]}>
                      <Icon name={isTask ? "person-add" : "people"} size={18} color={colors.brandPrimary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.kindTag}>{isTask ? "Task for a friend" : "Event invite"}</Text>
                      {whenLabel(a) ? <Muted style={{ fontSize: 12 }}>{whenLabel(a)}</Muted> : null}
                    </View>
                    {sent ? <Badge label={sent === "invite" ? "Invite sent" : "Sent"} tone="success" /> : null}
                  </View>
                  {!sent ? (
                    <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
                      <Input testID={`share-recipient-${a.id}`} label="To" value={recipient} onChangeText={(v) => setSt("recipient", v)} placeholder="Friend's name" autoCapitalize="words" />
                      <Input testID={`share-title-${a.id}`} label={isTask ? "Task" : "Event"} value={st.title ?? a.title} onChangeText={(v) => setSt("title", v)} />
                      <View style={{ flexDirection: "row", gap: spacing.sm }}>
                        <Button testID={`share-cancel-${a.id}`} title="Cancel" variant="secondary" onPress={() => setActions((cur) => cur.filter((x) => x.id !== a.id))} style={{ flex: 1 }} />
                        <Button testID={`share-send-${a.id}`} title={isTask ? "Send task" : "Send invite"} icon="paper-plane" onPress={() => sendShare(a)} style={{ flex: 1.4 }} />
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}

            {actions.filter((a) => a.intent !== "assign_task" && a.intent !== "invite_event").length ? <Text style={s.proposedTitle}>Actions</Text> : null}
            {actions.filter((a) => a.intent !== "assign_task" && a.intent !== "invite_event").map((a) => {
              const meta = ACTION_META[a.intent] ?? { icon: "flash" as IoniconName, label: a.intent };
              const label = a.intent === "search" ? `Search: ${a.query || a.title || ""}`
                : a.intent === "music" ? `Play: ${a.music_query || a.title || ""}`
                : a.intent === "complete_task" ? (a.done ? `Completed: ${a.title}` : `Not found: ${a.title}`)
                : `${meta.label}${a.contact ? ` · ${a.contact}` : ""}`;
              const actionable = ["search", "whatsapp", "email", "call", "music"].includes(a.intent);
              return (
                <View key={a.id} testID={`action-${a.intent}`} style={[s.item, { borderColor: colors.border }]}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <View style={[s.kind, { backgroundColor: colors.surfaceTertiary }]}>
                      <Icon name={meta.icon} size={18} color={a.done ? colors.success : colors.brandPrimary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.itemTitle} numberOfLines={2}>{label}</Text>
                      {a.message ? <Muted numberOfLines={2} style={{ marginTop: 2 }}>{a.message}</Muted> : null}
                    </View>
                    {actionable ? (
                      <Button testID={`action-do-${a.intent}`} title={a.intent === "call" ? "Call" : a.intent === "music" ? "Play" : "Open"} onPress={() => executeAction(a)} style={{ paddingHorizontal: 16, minHeight: 40 }} />
                    ) : null}
                  </View>
                </View>
              );
            })}
          </ScrollView>
          <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md, gap: spacing.sm }]}>
            {reviews.some((r) => r.status !== "APPROVED" && r.status !== "REJECTED") ? (
              <View style={{ flexDirection: "row", gap: spacing.sm }}>
                <Button testID="plan-reject" title="Discard" variant="secondary" onPress={() => finalize("reject")} style={{ flex: 1 }} />
                <Button testID="plan-approve-all" title="Approve all" icon="checkmark-done" onPress={() => finalize("all")} style={{ flex: 1.6 }} />
              </View>
            ) : (
              <Button testID="record-done" title="Done" onPress={() => router.back()} full />
            )}
          </View>
        </>
      )}

      {picker ? (
        <View style={s.pickerOverlay} testID="contact-picker">
          <Pressable style={s.pickerBackdrop} onPress={() => setPicker(null)} />
          <View style={[s.pickerSheet, { paddingBottom: insets.bottom + spacing.lg }]}>
            <Text style={s.proposedTitle}>{picker.kind === "call" ? "Call which contact?" : "Message which contact?"}</Text>
            <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
              {picker.matches.map((m) => (
                <Pressable key={m.id} testID={`picker-${m.id}`} onPress={() => pickContact(m)} style={s.pickerRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.itemTitle}>{m.name || m.phone}</Text>
                    <Muted style={{ fontSize: 12 }}>{m.phone}</Muted>
                  </View>
                  <Icon name={picker.kind === "call" ? "call" : "logo-whatsapp"} size={18} color={colors.brandPrimary} />
                </Pressable>
              ))}
            </View>
            <Button testID="picker-cancel" title="Cancel" variant="secondary" onPress={() => setPicker(null)} style={{ marginTop: spacing.md }} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} style={{ height: 34, paddingHorizontal: 14, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: active ? colors.brandPrimary : colors.surfaceTertiary, borderWidth: 1, borderColor: active ? colors.brandPrimary : colors.border }}>
      <Text style={{ color: active ? colors.onBrandPrimary : colors.onSurfaceTertiary, fontFamily: fonts.semibold, fontSize: 12.5, textTransform: "capitalize" }}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 22 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  orbLabel: { color: colors.muted, fontFamily: fonts.medium, fontSize: 14, marginTop: spacing.sm, textAlign: "center" },
  levelTrack: { width: 160, height: 6, borderRadius: 3, backgroundColor: colors.surfaceTertiary, overflow: "hidden", marginTop: spacing.sm },
  levelFill: { height: 6, borderRadius: 3 },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  summary: { flexDirection: "row", gap: 10, padding: spacing.lg, borderRadius: radius.lg },
  transcript: { padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceTertiary },
  proposedTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 16, marginTop: spacing.sm },
  item: { padding: spacing.md, borderRadius: radius.lg, borderWidth: 1.5, backgroundColor: colors.surfaceSecondary, flexDirection: "column", gap: 0 },
  kind: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  itemTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  kindTag: { color: colors.brandPrimary, fontFamily: fonts.semibold, fontSize: 12, textTransform: "capitalize" },
  fieldLabel: { color: colors.onSurfaceTertiary, fontFamily: fonts.medium, fontSize: 12.5 },
  liveBox: { marginTop: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surfaceTertiary, alignItems: "center", maxWidth: 320 },
  pickerOverlay: { ...StyleSheet.absoluteFillObject, justifyContent: "flex-end" },
  pickerBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.45)" },
  pickerSheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg, borderTopWidth: 1, borderColor: colors.border },
  pickerRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border },
}));
