import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { api } from "@/src/api";
import { calendarLabel } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Card, EmptyState, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { HeaderIconButton, ScreenHeader } from "@/src/ui/screen";

const META: Record<string, { title: string; singular: string; icon: IoniconName; when: (x: any) => string }> = {
  tasks: { title: "Tasks", singular: "task", icon: "checkbox", when: (x) => (x.due_at ? `Due ${calendarLabel(x.due_at)}` : "") },
  events: { title: "Events", singular: "event", icon: "calendar", when: (x) => calendarLabel(x.start_at) },
  reminders: { title: "Reminders", singular: "reminder", icon: "alarm", when: (x) => (x.remind_at ? calendarLabel(x.remind_at) : x.condition || "") },
};

export default function Library() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { type } = useLocalSearchParams<{ type: string }>();
  const meta = META[type as string] ?? META.tasks;

  const { data, refetch, isRefetching, isLoading } = useQuery<any[]>({
    queryKey: [type],
    queryFn: () => api.get(`/${type}`),
  });

  return (
    <View style={s.root}>
      <ScreenHeader title={meta.title} onBack={() => router.back()} right={<HeaderIconButton icon="add" testID={`library-add-${type}`} onPress={() => router.push(`/add-item?type=${meta.singular}`)} />} />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.sm }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {!isLoading && (!data || data.length === 0) ? (
          <EmptyState icon={`${meta.icon}-outline` as IoniconName} title={`No ${meta.title.toLowerCase()}`} subtitle={`Add a ${meta.singular} or ask Sage to create one.`} />
        ) : (
          (data ?? []).map((x) => (
            <Card key={x.id} testID={`lib-${type}-${x.id}`} onPress={() => router.push(`/edit-item?type=${meta.singular}&id=${x.id}`)}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={[s.icon, { backgroundColor: colors.brandTertiary }]}>
                  <Icon name={meta.icon} size={18} color={colors.onBrandTertiary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.title, x.status === "completed" && { textDecorationLine: "line-through", color: colors.muted }]} numberOfLines={1}>{x.title}</Text>
                  {meta.when(x) ? <Muted style={{ fontSize: 12 }}>{meta.when(x)}</Muted> : null}
                </View>
                {type === "tasks" && x.priority ? <Badge label={x.priority} tone={x.priority === "urgent" || x.priority === "high" ? "warning" : "neutral"} /> : null}
              </View>
            </Card>
          ))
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
