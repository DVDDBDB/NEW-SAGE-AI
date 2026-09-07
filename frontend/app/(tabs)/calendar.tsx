import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import dayjs from "dayjs";
import { useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { fmtTime } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Card, Chip, ChipRow, EmptyState, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { HeaderIconButton } from "@/src/ui/screen";

type Filter = "all" | "today" | "week";

export default function Calendar() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");

  const { data, refetch, isRefetching, isLoading } = useQuery<any[]>({
    queryKey: ["events"],
    queryFn: () => api.get("/events"),
  });

  const groups = useMemo(() => {
    const now = dayjs();
    let list = (data ?? []).filter((e) => dayjs(e.start_at).isAfter(now.subtract(1, "day")));
    if (filter === "today") list = list.filter((e) => dayjs(e.start_at).isSame(now, "day"));
    if (filter === "week") list = list.filter((e) => dayjs(e.start_at).isBefore(now.add(7, "day")));
    list.sort((a, b) => dayjs(a.start_at).valueOf() - dayjs(b.start_at).valueOf());
    const map: Record<string, any[]> = {};
    for (const e of list) {
      const key = dayjs(e.start_at).format("YYYY-MM-DD");
      (map[key] ||= []).push(e);
    }
    return Object.entries(map);
  }, [data, filter]);

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <View>
          <Text style={s.title}>Calendar</Text>
          <Muted>Your agenda</Muted>
        </View>
        <HeaderIconButton icon="add" testID="create-event" onPress={() => router.push("/add-item?type=event")} />
      </View>

      <View style={s.chipWrap}>
        <ChipRow>
          <Chip label="Upcoming" active={filter === "all"} onPress={() => setFilter("all")} testID="filter-all" />
          <Chip label="Today" active={filter === "today"} onPress={() => setFilter("today")} testID="filter-today" />
          <Chip label="This week" active={filter === "week"} onPress={() => setFilter("week")} testID="filter-week" />
        </ChipRow>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxxl }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {!isLoading && groups.length === 0 ? (
          <EmptyState icon="calendar-outline" title="No events" subtitle="Add an event or ask Sage to schedule one for you." />
        ) : (
          groups.map(([day, items]) => (
            <View key={day} style={{ marginBottom: spacing.lg }}>
              <Text style={s.day}>{dayjs(day).format("dddd, MMM D")}</Text>
              <View style={{ gap: spacing.sm }}>
                {items.map((e) => (
                  <Card key={e.id} testID={`event-${e.id}`}>
                    <View style={{ flexDirection: "row", gap: 12 }}>
                      <View style={s.timeCol}>
                        <Text style={s.time}>{fmtTime(e.start_at)}</Text>
                        {e.end_at ? <Text style={s.timeEnd}>{fmtTime(e.end_at)}</Text> : null}
                      </View>
                      <View style={s.timeBar} />
                      <View style={{ flex: 1 }}>
                        <Text style={s.eventTitle} numberOfLines={1}>{e.title}</Text>
                        {e.location ? (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 3 }}>
                            <Icon name="location-outline" size={13} color={colors.muted} />
                            <Muted numberOfLines={1}>{e.location}</Muted>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </Card>
                ))}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 26 },
  chipWrap: { paddingBottom: spacing.sm },
  day: { color: colors.onSurfaceTertiary, fontFamily: fonts.semibold, fontSize: 13, marginBottom: spacing.sm, textTransform: "uppercase", letterSpacing: 0.5 },
  timeCol: { width: 62 },
  time: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 13 },
  timeEnd: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, marginTop: 2 },
  timeBar: { width: 3, borderRadius: 2, backgroundColor: colors.brandPrimary },
  eventTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
}));
