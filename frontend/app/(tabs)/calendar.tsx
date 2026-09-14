import { useQuery } from "@tanstack/react-query";
import dayjs, { Dayjs } from "dayjs";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { fmtTime } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Card, EmptyState, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { HeaderIconButton } from "@/src/ui/screen";

type ViewMode = "month" | "week" | "day" | "agenda";
type Item = { id: string; type: "event" | "task" | "reminder"; title: string; at: string; location?: string; done?: boolean };

const TYPE_META: Record<Item["type"], { color: keyof any; icon: IoniconName }> = {
  event: { color: "brandPrimary", icon: "calendar" },
  task: { color: "warning", icon: "checkbox" },
  reminder: { color: "info", icon: "alarm" },
};

export default function Calendar() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [mode, setMode] = useState<ViewMode>("month");
  const [cursor, setCursor] = useState<Dayjs>(dayjs());
  const [selected, setSelected] = useState<Dayjs>(dayjs());

  const events = useQuery<any[]>({ queryKey: ["events"], queryFn: () => api.get("/events") });
  const tasks = useQuery<any[]>({ queryKey: ["tasks"], queryFn: () => api.get("/tasks") });
  const reminders = useQuery<any[]>({ queryKey: ["reminders"], queryFn: () => api.get("/reminders") });

  const items: Item[] = useMemo(() => {
    const out: Item[] = [];
    for (const e of events.data ?? []) if (e.start_at) out.push({ id: e.id, type: "event", title: e.title, at: e.start_at, location: e.location });
    for (const t of tasks.data ?? []) if (t.due_at) out.push({ id: t.id, type: "task", title: t.title, at: t.due_at, done: t.status === "completed" });
    for (const r of reminders.data ?? []) if (r.remind_at) out.push({ id: r.id, type: "reminder", title: r.title, at: r.remind_at });
    return out.sort((a, b) => dayjs(a.at).valueOf() - dayjs(b.at).valueOf());
  }, [events.data, tasks.data, reminders.data]);

  const byDay = useMemo(() => {
    const map: Record<string, Item[]> = {};
    for (const it of items) (map[dayjs(it.at).format("YYYY-MM-DD")] ||= []).push(it);
    return map;
  }, [items]);

  const refetchAll = () => { events.refetch(); tasks.refetch(); reminders.refetch(); };
  const isRefetching = events.isRefetching || tasks.isRefetching || reminders.isRefetching;

  const step = (dir: number) => {
    const unit = mode === "month" ? "month" : mode === "week" ? "week" : "day";
    setCursor((c) => c.add(dir, unit));
    if (mode === "day") setSelected((d) => d.add(dir, "day"));
  };
  const goToday = () => { setCursor(dayjs()); setSelected(dayjs()); };

  const headerLabel = mode === "month" ? cursor.format("MMMM YYYY")
    : mode === "week" ? `${cursor.startOf("week").format("MMM D")} – ${cursor.endOf("week").format("MMM D")}`
    : mode === "day" ? selected.format("ddd, MMM D, YYYY")
    : "Upcoming";

  // Month grid weeks
  const weeks = useMemo(() => {
    const start = cursor.startOf("month").startOf("week");
    const end = cursor.endOf("month").endOf("week");
    const days: Dayjs[] = [];
    let d = start;
    while (d.isBefore(end) || d.isSame(end, "day")) { days.push(d); d = d.add(1, "day"); }
    const rows: Dayjs[][] = [];
    for (let i = 0; i < days.length; i += 7) rows.push(days.slice(i, i + 7));
    return rows;
  }, [cursor]);

  const dayItems = (d: Dayjs) => byDay[d.format("YYYY-MM-DD")] ?? [];

  const openItem = (it: Item) => {
    if (it.type === "event") router.push(`/event/${it.id}`);
    else if (it.type === "task") router.push(`/task/${it.id}`);
    else router.push(`/edit-item?type=reminder&id=${it.id}`);
  };

  const ItemRow = ({ it }: { it: Item }) => (
    <Card key={it.id} testID={`cal-item-${it.id}`} onPress={() => openItem(it)}>
      <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
        <View style={[s.itemDot, { backgroundColor: (colors as any)[TYPE_META[it.type].color] }]} />
        <View style={s.timeCol}><Text style={s.time}>{fmtTime(it.at)}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={[s.eventTitle, it.done && { textDecorationLine: "line-through", color: colors.muted }]} numberOfLines={1}>{it.title}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 }}>
            <Icon name={TYPE_META[it.type].icon} size={12} color={colors.muted} />
            <Muted style={{ fontSize: 12, textTransform: "capitalize" }}>{it.type}{it.location ? ` · ${it.location}` : ""}</Muted>
          </View>
        </View>
      </View>
    </Card>
  );

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <View>
          <Text style={s.title}>Calendar</Text>
          <Muted>{headerLabel}</Muted>
        </View>
        <HeaderIconButton icon="add" testID="create-event" onPress={() => router.push("/add-item?type=event")} />
      </View>

      {/* View mode segmented control */}
      <View style={s.segment}>
        {(["month", "week", "day", "agenda"] as ViewMode[]).map((m) => (
          <Pressable key={m} testID={`cal-mode-${m}`} onPress={() => setMode(m)} style={[s.segBtn, mode === m && { backgroundColor: colors.brandPrimary }]}>
            <Text style={[s.segText, { color: mode === m ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>{m[0].toUpperCase() + m.slice(1)}</Text>
          </Pressable>
        ))}
      </View>

      {/* Nav bar */}
      {mode !== "agenda" ? (
        <View style={s.navBar}>
          <Pressable testID="cal-prev" onPress={() => step(-1)} style={s.navBtn}><Icon name="chevron-back" size={18} color={colors.onSurface} /></Pressable>
          <Pressable testID="cal-today" onPress={goToday} style={s.todayBtn}><Text style={s.todayText}>Today</Text></Pressable>
          <Pressable testID="cal-next" onPress={() => step(1)} style={s.navBtn}><Icon name="chevron-forward" size={18} color={colors.onSurface} /></Pressable>
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxxl }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetchAll} tintColor={colors.brandPrimary} />}
      >
        {mode === "month" ? (
          <>
            <View style={s.weekHead}>
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <Text key={i} style={s.weekHeadText}>{d}</Text>)}
            </View>
            {weeks.map((row, ri) => (
              <View key={ri} style={{ flexDirection: "row" }}>
                {row.map((d) => {
                  const inMonth = d.month() === cursor.month();
                  const isToday = d.isSame(dayjs(), "day");
                  const isSel = d.isSame(selected, "day");
                  const its = dayItems(d);
                  return (
                    <Pressable key={d.format("YYYY-MM-DD")} testID={`cal-day-${d.format("YYYY-MM-DD")}`} onPress={() => { setSelected(d); }} style={s.cell}>
                      <View style={[s.cellInner, isSel && { backgroundColor: colors.brandPrimary }, !isSel && isToday && { borderColor: colors.brandPrimary, borderWidth: 1.5 }]}>
                        <Text style={[s.cellNum, { color: isSel ? colors.onBrandPrimary : inMonth ? colors.onSurface : colors.muted }]}>{d.date()}</Text>
                      </View>
                      <View style={s.dotRow}>
                        {["event", "task", "reminder"].map((t) =>
                          its.some((x) => x.type === t) ? <View key={t} style={[s.miniDot, { backgroundColor: (colors as any)[TYPE_META[t as Item["type"]].color] }]} /> : null
                        )}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}
            <View style={{ marginTop: spacing.lg }}>
              <Text style={s.day}>{selected.format("dddd, MMM D")}</Text>
              <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
                {dayItems(selected).length ? dayItems(selected).map((it) => <ItemRow key={it.id} it={it} />)
                  : <Card><Muted>Nothing scheduled.</Muted></Card>}
              </View>
            </View>
          </>
        ) : mode === "week" ? (
          Array.from({ length: 7 }).map((_, i) => {
            const d = cursor.startOf("week").add(i, "day");
            const its = dayItems(d);
            return (
              <View key={i} style={{ marginBottom: spacing.lg }}>
                <Text style={[s.day, d.isSame(dayjs(), "day") && { color: colors.brandPrimary }]}>{d.format("ddd, MMM D")}</Text>
                <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
                  {its.length ? its.map((it) => <ItemRow key={it.id} it={it} />) : <Muted style={{ fontSize: 12 }}>—</Muted>}
                </View>
              </View>
            );
          })
        ) : mode === "day" ? (
          <View style={{ gap: spacing.sm }}>
            {dayItems(selected).length ? dayItems(selected).map((it) => <ItemRow key={it.id} it={it} />)
              : <EmptyState icon="calendar-outline" title="Nothing scheduled" subtitle="Tap + to add an event, or ask Sage." />}
          </View>
        ) : (
          // agenda
          (() => {
            const now = dayjs();
            const upcoming = items.filter((it) => dayjs(it.at).isAfter(now.subtract(1, "day")));
            const groups: Record<string, Item[]> = {};
            for (const it of upcoming) (groups[dayjs(it.at).format("YYYY-MM-DD")] ||= []).push(it);
            const entries = Object.entries(groups);
            if (!entries.length) return <EmptyState icon="calendar-outline" title="No upcoming items" subtitle="Events, task due-dates and reminders show here." />;
            return entries.map(([day, its]) => (
              <View key={day} style={{ marginBottom: spacing.lg }}>
                <Text style={s.day}>{dayjs(day).format("dddd, MMM D")}</Text>
                <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>{its.map((it) => <ItemRow key={it.id} it={it} />)}</View>
              </View>
            ));
          })()
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 26 },
  segment: { flexDirection: "row", backgroundColor: colors.surfaceTertiary, borderRadius: radius.md, padding: 4, gap: 4, marginHorizontal: spacing.lg },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: radius.sm, alignItems: "center" },
  segText: { fontFamily: fonts.semibold, fontSize: 12.5 },
  navBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  navBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  todayBtn: { paddingHorizontal: 18, height: 36, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  todayText: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 13 },
  weekHead: { flexDirection: "row", marginBottom: 4 },
  weekHeadText: { flex: 1, textAlign: "center", color: colors.muted, fontFamily: fonts.semibold, fontSize: 12 },
  cell: { flex: 1, aspectRatio: 1, alignItems: "center", justifyContent: "center", gap: 3, paddingVertical: 2 },
  cellInner: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  cellNum: { fontFamily: fonts.medium, fontSize: 13.5 },
  dotRow: { flexDirection: "row", gap: 3, height: 6 },
  miniDot: { width: 5, height: 5, borderRadius: 2.5 },
  day: { color: colors.onSurfaceTertiary, fontFamily: fonts.semibold, fontSize: 13, textTransform: "uppercase", letterSpacing: 0.5 },
  itemDot: { width: 8, height: 8, borderRadius: 4 },
  timeCol: { width: 58 },
  time: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 13 },
  eventTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
}));
