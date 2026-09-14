import dayjs from "dayjs";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/src/api";
import { fmtTime } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Body, Button, Card, Input, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";

const TZ_OFFSET = -new Date().getTimezoneOffset();

const SUGGESTIONS = [
  "Show my tasks for today",
  "What events do I have tomorrow?",
  "What do I have this week?",
  "Show my schedule for the next 7 days",
];

export default function Search() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [citations, setCitations] = useState<any[]>([]);
  const [schedule, setSchedule] = useState<any | null>(null);

  useEffect(() => {
    if (params.q) run(params.q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.q]);

  const run = async (q?: string) => {
    const question = (q ?? query).trim();
    if (!question) return;
    setQuery(question);
    setLoading(true);
    setAnswer(null);
    setSchedule(null);
    try {
      const sc = await api.post<any>("/schedule/query", { text: question, date: dayjs().format("YYYY-MM-DD"), offset: TZ_OFFSET });
      if (sc?.applicable) {
        setSchedule(sc);
        setLoading(false);
        return;
      }
      const res = await api.post<{ answer: string; citations: any[] }>("/ai/search", { query: question });
      setAnswer(res.answer);
      setCitations(res.citations ?? []);
    } catch (e) {
      setAnswer(e instanceof ApiError ? e.message : "Search failed");
      setCitations([]);
    } finally {
      setLoading(false);
    }
  };

  const openItem = (kind: "task" | "event", id: string) => router.push(kind === "event" ? `/event/${id}` : `/task/${id}`);

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <Text style={s.title}>Ask Sage</Text>
        <Pressable testID="search-close" onPress={() => router.back()} hitSlop={10} style={s.close}>
          <Icon name="close" size={22} color={colors.onSurface} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }} keyboardShouldPersistTaps="handled">
        <Muted>Ask anything about your tasks, events, notes, meetings and documents. Sage searches only your data.</Muted>
        {!answer && !schedule && !loading ? (
          <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
            {SUGGESTIONS.map((q) => (
              <Pressable key={q} testID={`suggest-${q.slice(0, 6)}`} onPress={() => run(q)} style={s.sug}>
                <Icon name="search-outline" size={16} color={colors.brandPrimary} />
                <Text style={s.sugText}>{q}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {loading ? <Card><Muted>Sage is thinking…</Muted></Card> : null}

        {schedule ? (
          <View style={{ gap: spacing.md }} testID="schedule-results">
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <Icon name="calendar" size={18} color={colors.brandPrimary} />
              <Text style={s.rangeTitle}>{schedule.range}</Text>
              {schedule.want_events ? <Badge label={`${schedule.counts.events} events`} tone="brand" /> : null}
              {schedule.want_tasks ? <Badge label={`${schedule.counts.tasks} tasks`} /> : null}
            </View>
            {(schedule.counts.events + schedule.counts.tasks) === 0 ? (
              <Card><Muted>Nothing scheduled for {String(schedule.range).toLowerCase()}.</Muted></Card>
            ) : null}
            {schedule.days.map((d: any) => {
              const hasAny = (d.events?.length || 0) + (d.tasks?.length || 0) > 0;
              if (!hasAny && schedule.start !== schedule.end) return null;
              return (
                <View key={d.date} style={{ gap: spacing.sm }}>
                  <Text style={s.dayLabel}>{dayjs(d.date).format("dddd, MMM D")}</Text>
                  {schedule.want_events && d.events?.length ? (
                    <View>
                      <Muted style={{ fontSize: 12, marginBottom: 4 }}>EVENTS</Muted>
                      <Card style={{ gap: 2 }}>
                        {d.events.map((ev: any, i: number) => (
                          <View key={ev.id + i}>
                            {i > 0 ? <View style={s.sep} /> : null}
                            <ScheduleRow item={ev} kind="event" onPress={() => openItem("event", ev.id)} />
                          </View>
                        ))}
                      </Card>
                    </View>
                  ) : null}
                  {schedule.want_tasks && d.tasks?.length ? (
                    <View>
                      <Muted style={{ fontSize: 12, marginBottom: 4 }}>TASKS</Muted>
                      <Card style={{ gap: 2 }}>
                        {d.tasks.map((tk: any, i: number) => (
                          <View key={tk.id + i}>
                            {i > 0 ? <View style={s.sep} /> : null}
                            <ScheduleRow item={tk} kind="task" onPress={() => openItem("task", tk.id)} />
                          </View>
                        ))}
                      </Card>
                    </View>
                  ) : null}
                  {!hasAny ? <Muted style={{ fontSize: 12 }}>No items</Muted> : null}
                </View>
              );
            })}
          </View>
        ) : null}

        {answer ? (
          <Card testID="search-answer">
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Icon name="sparkles" size={18} color={colors.brandPrimary} />
              <Body style={{ flex: 1 }}>{answer}</Body>
            </View>
            {citations.length > 0 ? (
              <View style={{ marginTop: spacing.md, gap: 6 }}>
                <Muted style={{ fontSize: 12 }}>Based on:</Muted>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {citations.map((c, i) => (
                    <View key={i} style={s.cit}>
                      <Icon name="document-text-outline" size={12} color={colors.onBrandTertiary} />
                      <Text style={s.citText} numberOfLines={1}>{c.title || c.type}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </Card>
        ) : null}
      </ScrollView>

      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          <View style={{ flexDirection: "row", gap: spacing.sm, alignItems: "flex-end" }}>
            <View style={{ flex: 1 }}>
              <Input testID="search-input" value={query} onChangeText={setQuery} placeholder="Ask Sage…" onSubmitEditing={() => run()} returnKeyType="send" />
            </View>
            <Button testID="search-submit" title="" icon="arrow-up" onPress={() => run()} loading={loading} style={{ width: 56, paddingHorizontal: 0 }} />
          </View>
        </View>
      </KeyboardStickyView>
    </View>
  );
}

function prio(p: string, colors: any) {
  if (p === "urgent") return colors.error;
  if (p === "high") return colors.warning;
  if (p === "medium") return colors.info;
  return colors.muted;
}

function ScheduleRow({ item, kind, onPress }: { item: any; kind: "task" | "event"; onPress: () => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const when = kind === "event" ? item.start_at : item.due_at;
  return (
    <Pressable testID={`sched-${kind}-${item.id}`} onPress={onPress} style={s.row}>
      {kind === "task" ? (
        <View style={[s.dot, { backgroundColor: prio(item.priority, colors) }]} />
      ) : (
        <Icon name="calendar" size={16} color={colors.brandPrimary} />
      )}
      <View style={{ flex: 1 }}>
        <Text style={[s.rowTitle, item.status === "completed" && { textDecorationLine: "line-through", color: colors.muted }]} numberOfLines={1}>{item.title}</Text>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          {when ? <Muted style={{ fontSize: 12 }}>{fmtTime(when)}</Muted> : <Muted style={{ fontSize: 12 }}>Any time</Muted>}
          {kind === "task" && item.priority ? <Muted style={{ fontSize: 12 }}>· {item.priority}</Muted> : null}
          {item.recurring ? <Muted style={{ fontSize: 12 }}>· recurring</Muted> : null}
          {item.source === "shared" ? <Muted style={{ fontSize: 12 }}>· shared</Muted> : null}
        </View>
      </View>
      <Icon name="chevron-forward" size={16} color={colors.muted} />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 22 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  sug: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surfaceSecondary, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: spacing.md },
  sugText: { flex: 1, color: colors.onSurface, fontFamily: fonts.medium, fontSize: 14 },
  cit: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: colors.brandTertiary, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5, maxWidth: 180 },
  citText: { color: colors.onBrandTertiary, fontFamily: fonts.medium, fontSize: 11 },
  rangeTitle: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 18 },
  dayLabel: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  rowTitle: { color: colors.onSurface, fontFamily: fonts.medium, fontSize: 15 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  sep: { height: 1, backgroundColor: colors.border },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
}));
