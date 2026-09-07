import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { api, ApiError } from "@/src/api";
import { calendarLabel } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Body, Card, EmptyState, Muted, SectionTitle } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { HeaderIconButton, ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

export default function ProjectDetail() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [summarizing, setSummarizing] = useState(false);

  const { data, refetch } = useQuery<any>({ queryKey: ["project", id], queryFn: () => api.get(`/projects/${id}/detail`) });
  const project = data?.project;

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["project", id] });
    qc.invalidateQueries({ queryKey: ["projects"] });
    qc.invalidateQueries({ queryKey: ["home"] });
  };

  const toggleTask = useMutation({
    mutationFn: (t: any) => api.patch(`/tasks/${t.id}`, { status: t.status === "completed" ? "open" : "completed" }),
    onSuccess: invalidate,
  });
  const togglePin = useMutation({
    mutationFn: () => api.patch(`/projects/${id}`, { pinned: !project?.pinned }),
    onSuccess: invalidate,
  });
  const del = useMutation({
    mutationFn: () => api.del(`/projects/${id}`),
    onSuccess: () => { invalidate(); toast.show("Project deleted", "info"); router.back(); },
  });

  const genSummary = async () => {
    setSummarizing(true);
    try {
      await api.post(`/projects/${id}/summary`);
      refetch();
      toast.show("Summary updated", "success");
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Failed", "error");
    } finally {
      setSummarizing(false);
    }
  };

  const onDelete = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      toast.show("Tap delete again to confirm", "info");
      setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    del.mutate();
  };

  return (
    <View style={s.root}>
      <ScreenHeader
        title={project?.name ?? "Project"}
        onBack={() => router.back()}
        right={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <HeaderIconButton icon={project?.pinned ? "pin" : "pin-outline"} testID="project-pin" onPress={() => togglePin.mutate()} />
            <HeaderIconButton icon="trash-outline" testID="project-delete" onPress={onDelete} />
          </View>
        }
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg }}>
        {project?.description ? <Muted>{project.description}</Muted> : null}

        <Card testID="project-ai-summary">
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <Icon name="sparkles" size={16} color={colors.brandPrimary} />
            <Text style={s.cardTitle}>AI Project Summary</Text>
          </View>
          {project?.ai_summary ? <Body style={{ fontSize: 14 }}>{project.ai_summary}</Body> : <Muted>Generate an AI status summary of this project.</Muted>}
          <Pressable testID="project-summary-generate" onPress={genSummary} disabled={summarizing} style={s.linkBtn}>
            <Text style={[s.linkText, { color: colors.brandPrimary }]}>{summarizing ? "Summarizing…" : project?.ai_summary ? "Regenerate" : "Generate summary"}</Text>
            <Icon name="arrow-forward" size={14} color={colors.brandPrimary} />
          </Pressable>
        </Card>

        {/* Tasks */}
        <View>
          <SectionTitle title={`Tasks (${data?.tasks?.length ?? 0})`} actionLabel="Add" onAction={() => router.push(`/add-item?type=task&projectId=${id}`)} />
          {data?.tasks?.length ? (
            <View style={{ gap: spacing.sm }}>
              {data.tasks.map((t: any) => (
                <Card key={t.id} testID={`ptask-${t.id}`}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <Pressable testID={`ptask-toggle-${t.id}`} onPress={() => toggleTask.mutate(t)}>
                      <Icon name={t.status === "completed" ? "checkmark-circle" : "ellipse-outline"} size={24} color={t.status === "completed" ? colors.success : colors.muted} />
                    </Pressable>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.taskTitle, t.status === "completed" && { textDecorationLine: "line-through", color: colors.muted }]} numberOfLines={1}>{t.title}</Text>
                      {t.due_at ? <Muted style={{ fontSize: 12 }}>{calendarLabel(t.due_at)}</Muted> : null}
                    </View>
                  </View>
                </Card>
              ))}
            </View>
          ) : (
            <Muted>No tasks yet.</Muted>
          )}
        </View>

        {/* Events */}
        <View>
          <SectionTitle title={`Events (${data?.events?.length ?? 0})`} actionLabel="Add" onAction={() => router.push(`/add-item?type=event&projectId=${id}`)} />
          {data?.events?.length ? (
            <View style={{ gap: spacing.sm }}>
              {data.events.map((e: any) => (
                <Card key={e.id} testID={`pevent-${e.id}`}>
                  <Text style={s.taskTitle} numberOfLines={1}>{e.title}</Text>
                  <Muted style={{ fontSize: 12, marginTop: 2 }}>{calendarLabel(e.start_at)}</Muted>
                </Card>
              ))}
            </View>
          ) : <Muted>No events yet.</Muted>}
        </View>

        {/* Notes */}
        <View>
          <SectionTitle title={`Notes (${data?.notes?.length ?? 0})`} actionLabel="Add" onAction={() => router.push(`/add-item?type=note&projectId=${id}`)} />
          {data?.notes?.length ? (
            <View style={{ gap: spacing.sm }}>
              {data.notes.map((n: any) => (
                <Card key={n.id} testID={`pnote-${n.id}`} onPress={() => router.push(`/note/${n.id}`)}>
                  <Text style={s.taskTitle} numberOfLines={1}>{n.title || "Untitled note"}</Text>
                  {n.body ? <Muted numberOfLines={2} style={{ marginTop: 2 }}>{n.body}</Muted> : null}
                </Card>
              ))}
            </View>
          ) : <Muted>No notes yet.</Muted>}
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  cardTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  linkBtn: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.md },
  linkText: { fontFamily: fonts.semibold, fontSize: 13 },
  taskTitle: { color: colors.onSurface, fontFamily: fonts.medium, fontSize: 15 },
}));
