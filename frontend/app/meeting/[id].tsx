import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, View } from "react-native";

import { api } from "@/src/api";
import { RevisionHistory } from "@/src/components/revision-history";
import { fmtDate } from "@/src/format";
import { shareText } from "@/src/share";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Body, Button, Card, Input, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

function buildSummaryText(m: any): string {
  const lines: string[] = [m.title || "Meeting"];
  if (m.summary_short) lines.push("", m.summary_short);
  const block = (label: string, items?: string[]) => {
    if (items?.length) lines.push("", `${label}:`, ...items.map((x) => `• ${x}`));
  };
  block("Key points", m.key_points);
  block("Decisions", m.decisions);
  block("Open questions", m.questions);
  if (m.action_items?.length) {
    lines.push("", "Action items:", ...m.action_items.map((a: any) => `• ${a.title}${a.assignee ? ` — ${a.assignee}` : ""}`));
  }
  return lines.join("\n");
}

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
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [items, setItems] = useState<{ title: string; assignee?: string }[]>([]);
  const toast = useToast();
  const qc = useQueryClient();

  const { data } = useQuery<any>({
    queryKey: ["meeting", id],
    queryFn: () => api.get(`/meetings/${id}`),
    refetchInterval: (q) => (q.state.data?.status === "processing" ? 3000 : false),
  });

  useEffect(() => {
    if (data && !editing) {
      setTitle(data.title ?? "");
      setItems((data.action_items ?? []).map((a: any) => ({ title: a.title ?? "", assignee: a.assignee ?? "" })));
    }
  }, [data, editing]);

  const keep = useMutation({
    mutationFn: (kept: boolean) => api.post(`/meetings/${id}/keep`, { kept }),
    onSuccess: (_r, kept) => {
      qc.invalidateQueries({ queryKey: ["meeting", id] });
      qc.invalidateQueries({ queryKey: ["meetings"] });
      toast.show(kept ? "Saved — recording won't expire" : "Recording auto-deletes after 30 days", "success");
    },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  const save = useMutation({
    mutationFn: () => api.patch(`/meetings/${id}`, {
      title: title.trim() || "Meeting",
      action_items: items.filter((it) => it.title.trim()).map((it) => ({ title: it.title.trim(), assignee: (it.assignee || "").trim() })),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["meeting", id] });
      qc.invalidateQueries({ queryKey: ["meetings"] });
      qc.invalidateQueries({ queryKey: ["revisions", "meetings", id] });
      setEditing(false);
      toast.show("Saved", "success");
    },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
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
      <ScreenHeader
        title={data?.title ?? "Meeting"}
        onBack={() => router.back()}
        right={
          data?.status === "ready" ? (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable testID="meeting-share" onPress={() => shareText(buildSummaryText(data), data.title)} hitSlop={10} style={s.iconBtn}>
                <Icon name="share-outline" size={20} color={colors.onSurface} />
              </Pressable>
              <Pressable testID="meeting-edit" onPress={() => setEditing((v) => !v)} hitSlop={10} style={s.iconBtn}>
                <Icon name={editing ? "close" : "create-outline"} size={20} color={editing ? colors.error : colors.onSurface} />
              </Pressable>
            </View>
          ) : (
            <Badge label={data?.status ?? ""} tone={data?.status === "failed" ? "error" : "warning"} />
          )
        }
      />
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
            {editing ? (
              <Card testID="meeting-edit-form">
                <Input testID="meeting-title-input" label="Title" value={title} onChangeText={setTitle} autoCapitalize="sentences" />
                <View style={{ height: spacing.md }} />
                <Text style={s.blockTitle}>Action items</Text>
                <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
                  {items.map((it, i) => (
                    <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Input
                          testID={`meeting-item-${i}`}
                          value={it.title}
                          onChangeText={(v) => setItems((cur) => cur.map((x, j) => (j === i ? { ...x, title: v } : x)))}
                          placeholder="Action item"
                        />
                      </View>
                      <Pressable testID={`meeting-item-remove-${i}`} onPress={() => setItems((cur) => cur.filter((_, j) => j !== i))} hitSlop={8} style={s.iconBtn}>
                        <Icon name="trash-outline" size={18} color={colors.error} />
                      </Pressable>
                    </View>
                  ))}
                </View>
                <Button testID="meeting-item-add" title="Add action item" icon="add" variant="secondary" onPress={() => setItems((cur) => [...cur, { title: "", assignee: "" }])} style={{ marginTop: spacing.sm }} />
                <Button testID="meeting-save" title="Save changes" icon="checkmark" onPress={() => save.mutate()} loading={save.isPending} style={{ marginTop: spacing.md }} />
              </Card>
            ) : null}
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
            {data.expires_at && data.audio_path ? (
              <Card testID="meeting-retention">
                <View style={s.keepRow}>
                  <Icon name={data.kept ? "lock-closed" : data.file_deleted ? "cloud-offline-outline" : "hourglass-outline"} size={20} color={data.kept ? colors.brandPrimary : colors.warning} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.blockTitle}>
                      {data.file_deleted ? "Recording removed" : data.kept ? "Kept — recording saved" : "Keep recording"}
                    </Text>
                    <Muted style={{ fontSize: 12 }}>
                      {data.file_deleted
                        ? "The audio was auto-deleted after 30 days. Summary and tasks are kept."
                        : data.kept
                          ? "The original recording is retained indefinitely."
                          : `Recording auto-deletes on ${fmtDate(data.expires_at)}. Turn on to keep it.`}
                    </Muted>
                  </View>
                  {!data.file_deleted ? (
                    <Switch
                      testID="meeting-keep-toggle"
                      value={!!data.kept}
                      onValueChange={(v) => keep.mutate(v)}
                      trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
                      thumbColor={colors.surfaceSecondary}
                    />
                  ) : null}
                </View>
              </Card>
            ) : null}

            <RevisionHistory coll="meetings" itemId={String(id)} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  keepRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  blockTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  speaker: { fontFamily: fonts.semibold, fontSize: 13 },
  speakerDot: { width: 8, height: 8, borderRadius: 4 },
}));
