import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { api } from "@/src/api";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Body, Button, Card, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

const SPEAKER_HUES = ["brandPrimary", "info", "warning", "success", "error"] as const;
function speakerColor(speaker: string, colors: any): string {
  const m = /(\d+)/.exec(speaker || "");
  const idx = m ? (parseInt(m[1], 10) - 1) % SPEAKER_HUES.length : 0;
  return colors[SPEAKER_HUES[Math.max(0, idx)]] ?? colors.brandPrimary;
}
function fmtTs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function ListBlock({ icon, title, items }: { icon: IoniconName; title: string; items: string[] }) {
  const s = useStyles();
  const { colors } = useTheme();
  if (!items || items.length === 0) return null;
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <Icon name={icon} size={16} color={colors.brandPrimary} />
        <Text style={s.blockTitle}>{title}</Text>
      </View>
      <View style={{ gap: 6 }}>
        {items.map((it, i) => (
          <View key={i} style={{ flexDirection: "row", gap: 8 }}>
            <Text style={{ color: colors.brandPrimary }}>•</Text>
            <Body style={{ flex: 1, fontSize: 14 }}>{it}</Body>
          </View>
        ))}
      </View>
    </Card>
  );
}

export default function MeetingDetail() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [showTranscript, setShowTranscript] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();

  const { data } = useQuery<any>({
    queryKey: ["meeting", id],
    queryFn: () => api.get(`/meetings/${id}`),
    refetchInterval: (q) => (q.state.data?.status === "processing" ? 3000 : false),
  });

  const followups = useMutation({
    mutationFn: () => api.post<{ created: number }>(`/meetings/${id}/create-followups`),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["home"] });
      toast.show(res.created ? `Added ${res.created} task(s)` : "No action items to add", res.created ? "success" : "info");
    },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  return (
    <View style={s.root}>
      <ScreenHeader title={data?.title ?? "Meeting"} onBack={() => router.back()} right={<Badge label={data?.status ?? ""} tone={data?.status === "ready" ? "success" : data?.status === "failed" ? "error" : "warning"} />} />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }}>
        {!data ? (
          <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 40 }} />
        ) : data.status === "processing" ? (
          <Card>
            <View style={{ alignItems: "center", gap: 12, paddingVertical: spacing.xl }}>
              <ActivityIndicator color={colors.brandPrimary} />
              <Text style={s.blockTitle}>Sage is analyzing the recording…</Text>
              <Muted style={{ textAlign: "center" }}>Transcription and summary are being generated.</Muted>
            </View>
          </Card>
        ) : data.status === "failed" ? (
          <Card>
            <Text style={s.blockTitle}>Processing failed</Text>
            <Muted style={{ marginTop: 6 }}>Sage couldn&apos;t process this recording. This usually means the AI key isn&apos;t configured yet.</Muted>
          </Card>
        ) : (
          <>
            {data.summary_short ? (
              <Card>
                <Text style={s.blockTitle}>Summary</Text>
                <Body style={{ marginTop: 6, fontSize: 14 }}>{data.summary_short}</Body>
                {data.summary_detailed ? <Body style={{ marginTop: 10, fontSize: 14, color: colors.onSurfaceTertiary }}>{data.summary_detailed}</Body> : null}
              </Card>
            ) : null}
            <ListBlock icon="bulb" title="Key points" items={data.key_points} />
            <ListBlock icon="checkmark-done" title="Decisions" items={data.decisions} />
            <ListBlock icon="help-circle" title="Open questions" items={data.questions} />
            <ListBlock icon="warning" title="Risks" items={data.risks} />
            {data.action_items?.length ? (
              <Card>
                <Text style={s.blockTitle}>Action items</Text>
                <View style={{ gap: 8, marginTop: 8 }}>
                  {data.action_items.map((a: any, i: number) => (
                    <View key={i} style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                      <Icon name="ellipse-outline" size={16} color={colors.muted} />
                      <Body style={{ flex: 1, fontSize: 14 }}>{a.title}{a.assignee ? ` — ${a.assignee}` : ""}</Body>
                    </View>
                  ))}
                </View>
                <Button
                  testID="meeting-create-followups"
                  title="Add all as tasks"
                  icon="add-circle"
                  variant="secondary"
                  onPress={() => followups.mutate()}
                  loading={followups.isPending}
                  style={{ marginTop: spacing.md }}
                />
              </Card>
            ) : null}
            {data.transcript || data.segments?.length ? (
              <Card>
                <Pressable onPress={() => setShowTranscript((v) => !v)} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text style={s.blockTitle}>Transcript</Text>
                    {data.segments?.length ? <Badge label="Diarized" tone="brand" /> : null}
                  </View>
                  <Icon name={showTranscript ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
                </Pressable>
                {showTranscript ? (
                  data.segments?.length ? (
                    <View style={{ marginTop: spacing.md, gap: spacing.md }}>
                      {data.segments.map((seg: any, i: number) => (
                        <View key={i} style={{ gap: 3 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <View style={[s.speakerDot, { backgroundColor: speakerColor(seg.speaker, colors) }]} />
                            <Text style={[s.speaker, { color: speakerColor(seg.speaker, colors) }]}>{seg.speaker || "Speaker"}</Text>
                            {typeof seg.ts === "number" ? <Muted style={{ fontSize: 11 }}>{fmtTs(seg.ts)}</Muted> : null}
                          </View>
                          <Body style={{ fontSize: 14, color: colors.onSurfaceTertiary }}>{seg.text}</Body>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Body style={{ marginTop: 10, fontSize: 13, color: colors.onSurfaceTertiary }}>{data.transcript}</Body>
                  )
                ) : null}
              </Card>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  blockTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  speaker: { fontFamily: fonts.semibold, fontSize: 13 },
  speakerDot: { width: 8, height: 8, borderRadius: 4 },
}));
