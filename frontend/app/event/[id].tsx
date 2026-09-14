import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { fmtDate, fmtTime } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Body, Button, Card, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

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

export default function EventDetail() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, isLoading, error } = useQuery<any>({
    queryKey: ["event", id],
    queryFn: () => api.get(`/events/${id}`),
    retry: false,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["event", id] });
    qc.invalidateQueries({ queryKey: ["events"] });
    qc.invalidateQueries({ queryKey: ["home"] });
    qc.invalidateQueries({ queryKey: ["briefing"] });
    qc.invalidateQueries();
  };

  const setCancelled = useMutation({
    mutationFn: (cancelled: boolean) => api.patch(`/events/${id}`, { cancelled }),
    onSuccess: (_r, c) => { invalidate(); toast.show(c ? "Event cancelled" : "Event reinstated", "info"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/events/${id}`),
    onSuccess: () => { invalidate(); toast.show("Event deleted", "info"); router.back(); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  if (isLoading) {
    return (
      <View style={s.root}>
        <ScreenHeader title="Event" onBack={() => router.back()} />
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 40 }} />
      </View>
    );
  }
  if (error || !data) {
    return (
      <View style={s.root}>
        <ScreenHeader title="Event" onBack={() => router.back()} />
        <View style={s.center}>
          <Icon name="alert-circle-outline" size={40} color={colors.muted} />
          <Muted>This event no longer exists.</Muted>
        </View>
      </View>
    );
  }

  const effEnd = data.end_at || data.start_at;
  const isPast = effEnd && new Date(effEnd).getTime() < Date.now();
  const cancelled = !!data.cancelled;
  const participants = (data.participants || []).join(", ");

  return (
    <View style={s.root}>
      <ScreenHeader
        title="Event"
        onBack={() => router.back()}
        right={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable testID="event-edit" onPress={() => router.push(`/edit-item?type=event&id=${id}`)} hitSlop={10} style={s.iconBtn}>
              <Icon name="create-outline" size={20} color={colors.onSurface} />
            </Pressable>
            <Pressable testID="event-delete" onPress={() => remove.mutate()} hitSlop={10} style={s.iconBtn}>
              <Icon name="trash-outline" size={20} color={colors.error} />
            </Pressable>
          </View>
        }
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120, gap: spacing.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Icon name="calendar" size={20} color={colors.brandPrimary} />
          <Text style={[s.title, cancelled && { textDecorationLine: "line-through", color: colors.muted }]}>{data.title}</Text>
        </View>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {cancelled ? <Badge label="Cancelled" tone="error" /> : isPast ? <Badge label="Past" tone="neutral" /> : <Badge label="Upcoming" tone="success" />}
        </View>

        {data.description ? <Card><Body>{data.description}</Body></Card> : null}

        <Card style={{ gap: 2 }}>
          <Row icon="albums-outline" label="Project" value={data.project_name || (data.project_id ? "Open project" : "")} onPress={data.project_id ? () => router.push(`/project/${data.project_id}`) : undefined} testID="event-project" />
          <Row icon="calendar-outline" label="Starts" value={data.start_at ? `${fmtDate(data.start_at)} · ${fmtTime(data.start_at)}` : ""} />
          <Row icon="time-outline" label="Ends" value={data.end_at ? `${fmtDate(data.end_at)} · ${fmtTime(data.end_at)}` : ""} />
          <Row icon="location-outline" label="Location" value={data.location} />
          <Row icon="people-outline" label="Participants" value={participants} />
          <Row icon="alarm-outline" label="Reminder" value={data.reminder_at ? `${fmtDate(data.reminder_at)} · ${fmtTime(data.reminder_at)}` : ""} />
        </Card>
      </ScrollView>

      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        {cancelled ? (
          <Button testID="event-reinstate" title="Reinstate event" icon="refresh" variant="secondary" onPress={() => setCancelled.mutate(false)} loading={setCancelled.isPending} full />
        ) : (
          <Button testID="event-cancel" title="Cancel event" icon="close-circle" variant="secondary" onPress={() => setCancelled.mutate(true)} loading={setCancelled.isPending} full />
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: 8, marginTop: spacing.xxl },
  title: { flex: 1, color: colors.onSurface, fontFamily: fonts.bold, fontSize: 22 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  rowValue: { color: colors.onSurface, fontFamily: fonts.medium, fontSize: 15 },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
}));
