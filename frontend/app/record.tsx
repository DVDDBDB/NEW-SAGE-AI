import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { AudioModule, RecordingPresets, useAudioRecorder } from "expo-audio";
import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/src/api";
import { calendarLabel } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Body, Button, Input, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { VoiceOrb } from "@/src/ui/orb";
import { useToast } from "@/src/ui/toast";

const EXAMPLES = [
  "Remind me to call Pranali tomorrow at 5pm",
  "Schedule a Grow Hospital meeting Friday at 3pm",
  "Add task pay electricity bill, high priority",
];

const KIND_ICON: Record<string, IoniconName> = { task: "checkbox", event: "calendar", reminder: "alarm" };

export default function Record() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [text, setText] = useState("");
  const [planning, setPlanning] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [reviews, setReviews] = useState<any[] | null>(null);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const startedAt = useRef(0);

  useEffect(() => {
    return () => {
      if (recording) recorder.stop().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ensureMic = async (): Promise<boolean> => {
    try {
      const perm = await AudioModule.getRecordingPermissionsAsync();
      if (perm.granted) return true;
      if (perm.canAskAgain) {
        const req = await AudioModule.requestRecordingPermissionsAsync();
        if (req.granted) return true;
        if (!req.canAskAgain) {
          toast.show("Enable microphone in Settings to use voice", "error");
          Linking.openSettings().catch(() => {});
        }
        return false;
      }
      toast.show("Microphone is blocked. Open Settings to allow it.", "error");
      Linking.openSettings().catch(() => {});
      return false;
    } catch {
      return false;
    }
  };

  const toBase64 = async (uri: string): Promise<string> =>
    new Promise(async (resolve, reject) => {
      try {
        const res = await fetch(uri);
        const blob = await res.blob();
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = reader.result as string;
          resolve(dataUrl.split(",")[1] ?? "");
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      } catch (e) {
        reject(e);
      }
    });

  const startRecording = async () => {
    const ok = await ensureMic();
    if (!ok) return;
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAt.current = Date.now();
      setRecording(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    } catch {
      toast.show("Could not start recording", "error");
    }
  };

  const stopRecording = async () => {
    setRecording(false);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) return;
      const seconds = Math.round((Date.now() - startedAt.current) / 1000);
      setTranscribing(true);
      const b64 = await toBase64(uri);
      const res = await api.post<{ transcript: string }>("/ai/transcribe", {
        audio_base64: b64,
        mime_type: "audio/m4a",
        duration_seconds: seconds,
      });
      setText(res.transcript || "");
      if (!res.transcript) toast.show("No speech detected", "info");
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Transcription unavailable", "error");
    } finally {
      setTranscribing(false);
    }
  };

  const onOrbPress = () => {
    if (transcribing || planning) return;
    recording ? stopRecording() : startRecording();
  };

  const runPlan = async () => {
    if (!text.trim()) return toast.show("Type or speak a command first", "error");
    setPlanning(true);
    try {
      const res = await api.post<{ summary: string; reviews: any[] }>("/ai/plan", { text: text.trim() });
      setSummary(res.summary);
      setReviews(res.reviews);
      const sel: Record<string, boolean> = {};
      res.reviews.forEach((r) => (sel[r.id] = true));
      setSelected(sel);
      if (res.reviews.length === 0) toast.show("Sage didn't find any actions", "info");
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Sage could not process that", "error");
    } finally {
      setPlanning(false);
    }
  };

  const finalize = async (mode: "all" | "selected" | "reject") => {
    if (!reviews) return;
    const pending = reviews.filter((r) => r.status === "PENDING_REVIEW" || r.status === "NEEDS_ATTENTION");
    try {
      if (mode === "reject") {
        await Promise.all(pending.map((r) => api.post(`/reviews/${r.id}/reject`)));
        toast.show("Discarded", "info");
      } else {
        const ids = mode === "all" ? pending.map((r) => r.id) : pending.filter((r) => selected[r.id]).map((r) => r.id);
        if (ids.length === 0) return toast.show("Select at least one action", "error");
        await api.post("/reviews/approve-batch", { ids });
        toast.show(`Added ${ids.length} item(s)`, "success");
      }
      qc.invalidateQueries();
      router.back();
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Action failed", "error");
    }
  };

  const whenLabel = (p: any) => calendarLabel(p.due_at || p.start_at || p.remind_at);

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <Text style={s.title}>Ask Sage</Text>
        <Pressable testID="record-close" onPress={() => router.back()} hitSlop={10} style={s.close}>
          <Icon name="close" size={22} color={colors.onSurface} />
        </Pressable>
      </View>

      {!reviews ? (
        <>
          <ScrollView contentContainerStyle={{ padding: spacing.lg, alignItems: "center" }} keyboardShouldPersistTaps="handled">
            <View style={{ paddingVertical: spacing.lg, alignItems: "center", gap: 8 }}>
              <VoiceOrb testID="record-orb" size={180} active={recording} icon={recording ? "stop" : "mic"} onPress={onOrbPress} />
              <Text style={s.orbLabel}>
                {recording ? "Listening… tap to stop" : transcribing ? "Transcribing…" : "Tap to speak, or type below"}
              </Text>
            </View>

            <View style={{ width: "100%", gap: spacing.md }}>
              <Input
                testID="record-text-input"
                value={text}
                onChangeText={setText}
                placeholder="e.g. Schedule a meeting Friday at 3pm and remind me Thursday"
                multiline
              />
              <Muted>Try one of these:</Muted>
              <View style={{ gap: spacing.sm }}>
                {EXAMPLES.map((ex) => (
                  <Pressable key={ex} testID={`example-${ex.slice(0, 6)}`} onPress={() => setText(ex)} style={s.example}>
                    <Icon name="sparkles-outline" size={15} color={colors.brandPrimary} />
                    <Text style={s.exampleText}>{ex}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </ScrollView>
          <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
            <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}>
              <Button testID="record-ask-button" title="Ask Sage" icon="sparkles" onPress={runPlan} loading={planning || transcribing} full />
            </View>
          </KeyboardStickyView>
        </>
      ) : (
        <>
          <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }}>
            {summary ? (
              <View style={[s.summary, { backgroundColor: colors.brandTertiary }]}>
                <Icon name="sparkles" size={16} color={colors.onBrandTertiary} />
                <Body style={{ flex: 1, color: colors.onBrandTertiary, fontSize: 14 }}>{summary}</Body>
              </View>
            ) : null}
            <Text style={s.proposedTitle}>Proposed actions ({reviews.length})</Text>
            {reviews.map((r) => {
              const done = r.status === "APPROVED";
              const isSel = !!selected[r.id];
              return (
                <Pressable
                  key={r.id}
                  testID={`plan-item-${r.id}`}
                  disabled={done}
                  onPress={() => setSelected((cur) => ({ ...cur, [r.id]: !cur[r.id] }))}
                  style={[s.item, { borderColor: isSel && !done ? colors.brandPrimary : colors.border }]}
                >
                  <View style={[s.kind, { backgroundColor: colors.surfaceTertiary }]}>
                    <Icon name={KIND_ICON[r.kind] ?? "sparkles"} size={18} color={colors.brandPrimary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.itemTitle} numberOfLines={2}>{r.title}</Text>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                      <Text style={s.kindTag}>{r.kind}</Text>
                      {whenLabel(r.payload) ? <Muted style={{ fontSize: 12 }}>· {whenLabel(r.payload)}</Muted> : null}
                      {r.status === "NEEDS_ATTENTION" ? <Badge label="Needs attention" tone="error" /> : null}
                      {done ? <Badge label="Added" tone="success" /> : null}
                    </View>
                  </View>
                  {!done ? (
                    <Icon name={isSel ? "checkmark-circle" : "ellipse-outline"} size={22} color={isSel ? colors.brandPrimary : colors.muted} />
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
          <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md, gap: spacing.sm }]}>
            <View style={{ flexDirection: "row", gap: spacing.sm }}>
              <Button testID="plan-reject" title="Discard" variant="secondary" onPress={() => finalize("reject")} style={{ flex: 1 }} />
              <Button testID="plan-approve-selected" title="Approve selected" variant="secondary" onPress={() => finalize("selected")} style={{ flex: 1.4 }} />
            </View>
            <Button testID="plan-approve-all" title="Approve all" icon="checkmark-done" onPress={() => finalize("all")} full />
          </View>
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 22 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  orbLabel: { color: colors.muted, fontFamily: fonts.medium, fontSize: 14, marginTop: spacing.sm },
  example: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surfaceSecondary, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: spacing.md },
  exampleText: { flex: 1, color: colors.onSurface, fontFamily: fonts.regular, fontSize: 13.5 },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  summary: { flexDirection: "row", gap: 10, padding: spacing.lg, borderRadius: radius.lg },
  proposedTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 16, marginTop: spacing.sm },
  item: { flexDirection: "row", alignItems: "center", gap: 12, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1.5, backgroundColor: colors.surfaceSecondary },
  kind: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  itemTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  kindTag: { color: colors.brandPrimary, fontFamily: fonts.semibold, fontSize: 12, textTransform: "capitalize" },
}));
