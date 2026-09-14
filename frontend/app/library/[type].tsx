import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { api } from "@/src/api";
import { calendarLabel, overdueLabel } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Card, Chip, ChipRow, EmptyState, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { HeaderIconButton, ScreenHeader } from "@/src/ui/screen";

const FILTERS: Record<string, string[]> = {
  tasks: ["All", "Active", "Overdue", "Completed"],
  events: ["All", "Upcoming", "Today", "Past", "Cancelled"],
  reminders: [],
};

const META: Record<string, { title: string; singular: string; icon: IoniconName; when: (x: any) => string }> = {
  tasks: { title: "Tasks", singular: "task", icon: "checkbox", when: (x) => (x.due_at ? `Due ${calendarLabel(x.due_at)}` : "") },
  events: { title: "Events", singular: "event", icon: "calendar", when: (x) => calendarLabel(x.start_at) },
  reminders: { title: "Reminders", singular: "reminder", icon: "alarm", when: (x) => (x.remind_at ? calendarLabel(x.remind_at) : x.condition || "") },
};

function taskPasses(x: any, f: string): boolean {
  const now = Date.now();
  const active = x.status !== "completed" && x.status !== "cancelled";
  const overdue = active && x.due_at && new Date(x.due_at).getTime() < now;
  if (f === "Active") return active;
  if (f === "Overdue") return overdue;
  if (f === "Completed") return x.status === "completed";
  return true;
}

function eventPasses(x: any, f: string): boolean {
  const now = Date.now();
  const effEnd = x.end_at || x.start_at;
  const past = effEnd && new Date(effEnd).getTime() < now;
  if (f === "Cancelled") return !!x.cancelled;
  if (x.cancelled) return f === "All";
  if (f === "Upcoming") return !past;
  if (f === "Past") return !!past;
  if (f === "Today") return x.start_at && dayjs(x.start_at).isSame(dayjs(), "day");
  return true;
}

export default function Library() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { type } = useLocalSearchParams<{ type: string }>();
  const meta = META[type as string] ?? META.tasks;
  const filters = FILTERS[type as string] ?? [];
  const [filter, setFilter] = useState("All");

  const { data, refetch, isRefetching, isLoading } = useQuery<any[]>({
    queryKey: [type],
    queryFn: () => api.get(`/${type}`),
  });

  const rows = useMemo(() => {
    const all = data ?? [];
    if (type === "tasks") return all.filter((x) => taskPasses(x, filter));
    if (type === "events") return all.filter((x) => eventPasses(x, filter));
    return all;
  }, [data, filter, type]);

  const openItem = (x: any) => {
    if (type === "tasks") router.push(`/task/${x.id}`);
    else if (type === "events") router.push(`/event/${x.id}`);
    else router.push(`/edit-item?type=${meta.singular}&id=${x.id}`);
  };

  return (
    <View style={s.root}>
      <ScreenHeader title={meta.title} onBack={() => router.back()} right={<HeaderIconButton icon="add" testID={`library-add-${type}`} onPress={() => router.push(`/add-item?type=${meta.singular}`)} />} />
      {filters.length ? (
        <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
          <ChipRow>
            {filters.map((f) => (
              <Chip key={f} label={f} active={filter === f} onPress={() => setFilter(f)} testID={`lib-filter-${f.toLowerCase()}`} />
            ))}
          </ChipRow>
        </View>
      ) : null}
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingTop: filters.length ? 0 : spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.sm }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {!isLoading && rows.length === 0 ? (
          <EmptyState icon={`${meta.icon}-outline` as IoniconName} title={`No ${meta.title.toLowerCase()}`} subtitle={filter === "All" ? `Add a ${meta.singular} or ask Sage to create one.` : `Nothing under "${filter}".`} />
        ) : (
          rows.map((x) => {
            const overdue = type === "tasks" && x.status !== "completed" && x.status !== "cancelled" && x.due_at && new Date(x.due_at).getTime() < Date.now();
            const past = type === "events" && !x.cancelled && (x.end_at || x.start_at) && new Date(x.end_at || x.start_at).getTime() < Date.now();
            return (
              <Card key={x.id} testID={`lib-${type}-${x.id}`} onPress={() => openItem(x)}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <View style={[s.icon, { backgroundColor: colors.brandTertiary }]}>
                    <Icon name={meta.icon} size={18} color={colors.onBrandTertiary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.title, (x.status === "completed" || x.cancelled) && { textDecorationLine: "line-through", color: colors.muted }]} numberOfLines={1}>{x.title}</Text>
                    {overdue ? (
                      <Muted style={{ fontSize: 12, color: colors.error }}>{overdueLabel(x.due_at)}</Muted>
                    ) : meta.when(x) ? (
                      <Muted style={{ fontSize: 12 }}>{meta.when(x)}{past ? " · Past" : ""}</Muted>
                    ) : past ? <Muted style={{ fontSize: 12 }}>Past</Muted> : null}
                  </View>
                  {type === "tasks" && x.priority ? <Badge label={x.priority} tone={overdue ? "error" : x.priority === "urgent" || x.priority === "high" ? "warning" : "neutral"} /> : null}
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  icon: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  title: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
}));
