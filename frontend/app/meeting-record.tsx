import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { RecordingPresets, useAudioRecorder } from "expo-audio";
import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/src/api";
import { ensureRecordingReady, readAudioAsBase64 } from "@/src/audio";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Button, Input, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { VoiceOrb } from "@/src/ui/orb";
import { useToast } from "@/src/ui/toast";

export default function MeetingRecord() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [title, setTitle] = useState("Untitled Meeting");
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [transcript, setTranscript] = useState("");
  const timer = useRef<any>(null);
  const startedAt = useRef(0);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const ensureMic = async () => {
    const ready = await ensureRecordingReady();
    if (!ready.ok) {
      toast.show(ready.blocked ? "Microphone is blocked. Enable it in Settings." : "Microphone permission is needed", "error");
      return false;
    }
    return true;
  };

  const start = async () => {
    if (!(await ensureMic())) return;
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAt.current = Date.now();
      setRecording(true);
      setSeconds(0);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      timer.current = setInterval(() => setSeconds((x) => x + 1), 1000);
    } catch {
      toast.show("Could not start recording", "error");
    }
  };

  const finalize = async (audioB64: string | null, mime: string, dur: number) => {
    setProcessing(true);
    try {
      const meeting = await api.post<any>("/meetings", { title });
      const body: any = { duration_seconds: dur };
      if (audioB64) { body.audio_base64 = audioB64; body.mime_type = mime; }
      else if (transcript.trim()) { body.transcript = transcript.trim(); }
      await api.post(`/meetings/${meeting.id}/transcribe`, body);
      qc.invalidateQueries({ queryKey: ["meetings"] });
      router.replace(`/meeting/${meeting.id}`);
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Processing failed", "error");
      setProcessing(false);
    }
  };

  const finishRecording = async () => {
    if (timer.current) clearInterval(timer.current);
    setRecording(false);
    const dur = Math.round((Date.now() - startedAt.current) / 1000);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) return toast.show("No audio captured", "error");
      const { base64, mime } = await readAudioAsBase64(uri);
      if (!base64) return toast.show("No audio captured", "error");
      finalize(base64, mime, dur);
    } catch {
      toast.show("Could not finish recording", "error");
    }
  };

  const finishTranscript = () => {
    if (!transcript.trim()) return toast.show("Paste a transcript or record audio", "error");
    finalize(null, "", 0);
  };

  const mmss = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <Text style={s.title}>Record Meeting</Text>
        <Pressable testID="mrec-close" onPress={() => router.back()} hitSlop={10} style={s.close}>
          <Icon name="close" size={22} color={colors.onSurface} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg }} keyboardShouldPersistTaps="handled">
        <Input testID="mrec-title" value={title} onChangeText={setTitle} placeholder="Meeting title" />

        <View style={{ alignItems: "center", gap: 10, paddingVertical: spacing.md }}>
          <VoiceOrb testID="mrec-orb" size={170} active={recording} icon={recording ? "stop" : "mic"} onPress={processing ? undefined : (recording ? finishRecording : start)} />
          <Text style={s.timer}>{recording ? mmss : processing ? "Processing…" : "Tap to record"}</Text>
          <Muted style={{ textAlign: "center" }}>Sage transcribes and summarizes with Gemini after you finish.</Muted>
        </View>

        {recording ? (
          <Button testID="mrec-finish" title="Finish & transcribe" icon="checkmark-done" onPress={finishRecording} loading={processing} full />
        ) : null}

        {!recording && !processing ? (
          <View style={{ gap: spacing.sm }}>
            <Muted>Or paste a transcript to summarize without recording:</Muted>
            <Input testID="mrec-transcript" value={transcript} onChangeText={setTranscript} placeholder="Paste meeting transcript here…" multiline style={{ minHeight: 120 }} />
            <Button testID="mrec-transcript-finish" title="Summarize transcript" variant="secondary" onPress={finishTranscript} loading={processing} />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 22 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  timer: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 26, marginTop: spacing.sm },
}));
