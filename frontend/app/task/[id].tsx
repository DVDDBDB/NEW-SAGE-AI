import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { fmtDate, fmtTime, overdueLabel } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Body, Button, Card, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

function priorityColor(p: string, colors: any) {
  if (p === "urgent") return colors.error;
  if (p === "high") return colors.warning;
  if (p === "medium") return colors.info;
  return colors.muted;
}

function Row({ icon, label, value, onPress, testID }: { icon: IoniconName; label: string; value?: string; onPress?: () => void; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  if (!value) return null;
  return (
    <Pressable disabled={!onPress} onPress={onPress} testID={testID} style={s.row}>
      <Icon name={icon} size={18} color={colors.muted} />
      <View style={{ flex: 1 }}>
        <Muted style={{ fontSize: 12 }}>{label}</Muted>
        <Text style={[s.rowValue, onPress && { color: colors.brandPrimary }]}>{value}</Text>
      </View>
      {onPress ? <Icon name="chevron-forward" size={16} color={colors.muted} /> : null}
    </Pressable>
  );
}

export default function TaskDetail() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, isLoading, error } = useQuery<any>({
    queryKey: ["task", id],
    queryFn: () => api.get(`/tasks/${id}`),
    retry: false,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["task", id] });
    qc.invalidateQueries({ queryKey: ["tasks"] });
    qc.invalidateQueries({ queryKey: ["home"] });
    qc.invalidateQueries({ queryKey: ["briefing"] });
    qc.invalidateQueries();
  };

  const setStatus = useMutation({
    mutationFn: (status: string) => api.patch(`/tasks/${id}`, { status }),
    onSuccess: (_r, status) => { invalidate(); toast.show(status === "completed" ? "Marked complete" : "Task reopened", "success"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/tasks/${id}`),
    onSuccess: () => { invalidate(); toast.show("Task deleted", "info"); router.back(); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  if (isLoading) {
    return (
      <View style={s.root}>
        <ScreenHeader title="Task" onBack={() => router.back()} />
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 40 }} />
      </View>
    );
  }
  if (error || !data) {
    return (
      <View style={s.root}>
        <ScreenHeader title="Task" onBack={() => router.back()} />
        <View style={s.center}>
          <Icon name="alert-circle-outline" size={40} color={colors.muted} />
          <Muted>This task no longer exists.</Muted>
        </View>
      </View>
    );
  }

  const completed = data.status === "completed";
  const cancelled = data.status === "cancelled";
  const overdue = !completed && !cancelled && data.due_at && new Date(data.due_at).getTime() < Date.now();
  const people = (data.people || []).join(", ");
  const attachments = data.attachments || [];

  return (
    <View style={s.root}>
      <ScreenHeader
        title="Task"
        onBack={() => router.back()}
        right={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable testID="task-edit" onPress={() => router.push(`/edit-item?type=task&id=${id}`)} hitSlop={10} style={s.iconBtn}>
              <Icon name="create-outline" size={20} color={colors.onSurface} />
            </Pressable>
            <Pressable testID="task-delete" onPress={() => remove.mutate()} hitSlop={10} style={s.iconBtn}>
              <Icon name="trash-outline" size={20} color={colors.error} />
            </Pressable>
          </View>
        }
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120, gap: spacing.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={[s.dot, { backgroundColor: priorityColor(data.priority, colors) }]} />
          <Text style={[s.title, completed && { textDecorationLine: "line-through", color: colors.muted }]}>{data.title}</Text>
        </View>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {overdue ? <Badge label={overdueLabel(data.due_at).toUpperCase()} tone="error" /> : null}
          <Badge label={completed ? "Completed" : cancelled ? "Cancelled" : data.status === "in_progress" ? "In progress" : "Open"} tone={completed ? "success" : cancelled ? "neutral" : "warning"} />
        </View>

        {data.description ? <Card><Body>{data.description}</Body></Card> : null}

        <Card style={{ gap: 2 }}>
          <Row icon="albums-outline" label="Project" value={data.project_name || (data.project_id ? "Open project" : "")} onPress={data.project_id ? () => router.push(`/project/${data.project_id}`) : undefined} testID="task-project" />
          <Row icon="flag-outline" label="Priority" value={data.priority} />
          <Row icon="calendar-outline" label="Due date" value={fmtDate(data.due_at)} />
          <Row icon="time-outline" label="Due time" value={fmtTime(data.due_at)} />
          <Row icon="alarm-outline" label="Reminder" value={data.reminder_at ? `${fmtDate(data.reminder_at)} · ${fmtTime(data.reminder_at)}` : ""} />
          <Row icon="people-outline" label="Assigned" value={people} />
          {completed && data.completed_at ? <Row icon="checkmark-done-outline" label="Completed" value={`${fmtDate(data.completed_at)} · ${fmtTime(data.completed_at)}`} /> : null}
        </Card>

        {attachments.length ? (
          <Card style={{ gap: spacing.sm }}>
            <Text style={s.section}>Attachments</Text>
            {attachments.map((a: any, i: number) => (
              <Pressable key={i} testID={`task-attach-${i}`} onPress={() => a.url && Linking.openURL(a.url).catch(() => {})} style={s.attach}>
                <Icon name="document-attach-outline" size={18} color={colors.brandPrimary} />
                <Text style={s.rowValue} numberOfLines={1}>{a.name || a.title || `Attachment ${i + 1}`}</Text>
              </Pressable>
            ))}
          </Card>
        ) : null}
      </ScrollView>

      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        {completed ? (
          <Button testID="task-reopen" title="Reopen task" icon="refresh" variant="secondary" onPress={() => setStatus.mutate("open")} loading={setStatus.isPending} full />
        ) : (
          <Button testID="task-complete" title="Mark complete" icon="checkmark-done" onPress={() => setStatus.mutate("completed")} loading={setStatus.isPending} full />
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: 8, marginTop: spacing.xxl },
  title: { flex: 1, color: colors.onSurface, fontFamily: fonts.bold, fontSize: 22 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  rowValue: { color: colors.onSurface, fontFamily: fonts.medium, fontSize: 15, textTransform: "capitalize" },
  section: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  attach: { flexDirection: "row", alignItems: "center", gap: 10 },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
}));
