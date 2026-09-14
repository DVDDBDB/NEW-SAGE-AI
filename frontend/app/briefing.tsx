import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";

import { api } from "@/src/api";
import { fmtTime } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Card, EmptyState, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";

const TZ_OFFSET = -new Date().getTimezoneOffset(); // minutes east of UTC

function priorityColor(p: string, colors: any) {
  if (p === "urgent") return colors.error;
  if (p === "high") return colors.warning;
  if (p === "medium") return colors.info;
  return colors.muted;
}

export default function Briefing() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const [day, setDay] = useState(() => dayjs());
  const dateStr = day.format("YYYY-MM-DD");

  const { data, refetch, isRefetching, isLoading } = useQuery<any>({
    queryKey: ["briefing", "day", dateStr],
    queryFn: () => api.get(`/briefing/day?date=${dateStr}&offset=${TZ_OFFSET}`),
    refetchOnWindowFocus: true,
  });

  const label = useMemo(() => {
    const t = dayjs();
    if (day.isSame(t, "day")) return "Today";
    if (day.isSame(t.add(1, "day"), "day")) return "Tomorrow";
    if (day.isSame(t.subtract(1, "day"), "day")) return "Yesterday";
    return day.format("dddd, MMM D");
  }, [day]);

  const openItem = (kind: "task" | "event", id: string) => router.push(kind === "event" ? `/event/${id}` : `/task/${id}`);

  const Row = ({ item, kind }: { item: any; kind: "task" | "event"; }) => {
    const when = kind === "event" ? item.start_at : item.due_at;
    return (
      <Pressable testID={`briefing-${kind}-${item.id}`} onPress={() => openItem(kind, item.id)} style={s.row}>
        {kind === "task" ? (
          <View style={[s.dot, { backgroundColor: priorityColor(item.priority, colors) }]} />
        ) : (
          <Icon name="calendar" size={16} color={colors.brandPrimary} />
        )}
        <View style={{ flex: 1 }}>
          <Text style={[s.rowTitle, item.status === "completed" && { textDecorationLine: "line-through", color: colors.muted }]} numberOfLines={1}>
            {item.title}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {when ? <Muted style={{ fontSize: 12 }}>{fmtTime(when)}</Muted> : <Muted style={{ fontSize: 12 }}>Any time</Muted>}
            {item.location ? <Muted style={{ fontSize: 12 }}>· {item.location}</Muted> : null}
            {item.recurring ? <Tag label="Recurring" /> : null}
            {item.source === "shared" ? <Tag label="Shared" /> : null}
            {item.source === "meeting" ? <Tag label="From meeting" /> : null}
          </View>
        </View>
        <Icon name="chevron-forward" size={16} color={colors.muted} />
      </Pressable>
    );
  };

  const Section = ({ title, icon, items, kind, tone }: { title: string; icon: IoniconName; items: any[]; kind: "task" | "event"; tone?: "error" }) => {
    if (!items?.length) return null;
    return (
      <View style={{ gap: spacing.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name={icon} size={16} color={tone === "error" ? colors.error : colors.brandPrimary} />
          <Text style={[s.sectionTitle, tone === "error" && { color: colors.error }]}>{title}</Text>
          <Badge label={String(items.length)} tone={tone === "error" ? "error" : "neutral"} />
        </View>
        <Card style={{ gap: 2 }}>
          {items.map((it, i) => (
            <View key={it.id + i}>
              {i > 0 ? <View style={s.sep} /> : null}
              <Row item={it} kind={kind} />
            </View>
          ))}
        </Card>
      </View>
    );
  };

  const nothing = data && !data.overdue?.length && !data.timed_events?.length && !data.all_day_events?.length
    && !data.tasks_due?.length && !data.completed?.length;

  return (
    <View style={s.root}>
      <ScreenHeader title="Daily briefing" onBack={() => router.back()} />
      <View style={s.dateBar}>
        <Pressable testID="briefing-prev" onPress={() => setDay((d) => d.subtract(1, "day"))} hitSlop={10} style={s.navBtn}>
          <Icon name="chevron-back" size={20} color={colors.onSurface} />
        </Pressable>
        <Pressable testID="briefing-today" onPress={() => setDay(dayjs())} style={{ flex: 1, alignItems: "center" }}>
          <Text style={s.dateLabel}>{label}</Text>
          <Muted style={{ fontSize: 12 }}>{day.format("MMM D, YYYY")}</Muted>
        </Pressable>
        <Pressable testID="briefing-next" onPress={() => setDay((d) => d.add(1, "day"))} hitSlop={10} style={s.navBtn}>
          <Icon name="chevron-forward" size={20} color={colors.onSurface} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {data ? (
          <View style={s.countRow} testID="briefing-counts">
            <View style={s.countPill}>
              <Text style={s.countNum}>{data.counts?.events ?? 0}</Text>
              <Muted style={{ fontSize: 12 }}>events</Muted>
            </View>
            <View style={s.countPill}>
              <Text style={s.countNum}>{data.counts?.tasks ?? 0}</Text>
              <Muted style={{ fontSize: 12 }}>tasks due</Muted>
            </View>
          </View>
        ) : null}

        {!isLoading && nothing ? (
          <EmptyState icon="sunny-outline" title="Nothing scheduled" subtitle="No events or tasks for this day. Enjoy the calm — or add something." />
        ) : null}

        <Section title="Overdue" icon="alert-circle" items={data?.overdue ?? []} kind="task" tone="error" />
        <Section title="All-day" icon="today" items={data?.all_day_events ?? []} kind="event" />
        <Section title="Events" icon="calendar" items={data?.timed_events ?? []} kind="event" />
        <Section title="Tasks due" icon="checkbox" items={data?.tasks_due ?? []} kind="task" />
        <Section title="Completed" icon="checkmark-done" items={data?.completed ?? []} kind="task" />
      </ScrollView>
    </View>
  );
}

function Tag({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ backgroundColor: colors.brandTertiary, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 }}>
      <Text style={{ color: colors.onBrandTertiary, fontFamily: fonts.semibold, fontSize: 10 }}>{label}</Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  dateBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm },
  navBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  dateLabel: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 18 },
  countRow: { flexDirection: "row", gap: spacing.md },
  countPill: { flex: 1, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, alignItems: "center", paddingVertical: spacing.md, gap: 2 },
  countNum: { color: colors.brandPrimary, fontFamily: fonts.bold, fontSize: 24 },
  sectionTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15, flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  rowTitle: { color: colors.onSurface, fontFamily: fonts.medium, fontSize: 15 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  sep: { height: 1, backgroundColor: colors.border },
}));
