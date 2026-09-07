import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { fmtDate } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Body, Card, EmptyState, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { HeaderIconButton } from "@/src/ui/screen";

export default function Projects() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const { data, refetch, isRefetching, isLoading } = useQuery<any[]>({
    queryKey: ["projects"],
    queryFn: () => api.get("/projects"),
  });

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <View>
          <Text style={s.title}>Projects</Text>
          <Muted>Your organized containers</Muted>
        </View>
        <HeaderIconButton icon="add" testID="create-project" onPress={() => router.push("/add-item?type=project")} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {!isLoading && (!data || data.length === 0) ? (
          <EmptyState
            icon="albums-outline"
            title="No projects yet"
            subtitle="Create a project to group your tasks, events, notes and meetings. Sage can also create them automatically."
          />
        ) : (
          <View style={{ gap: spacing.md }}>
            {(data ?? []).map((p) => (
              <Card key={p.id} testID={`project-${p.id}`} onPress={() => router.push(`/project/${p.id}`)}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <View style={[s.icon, { backgroundColor: colors.brandTertiary }]}>
                    <Icon name="folder" size={20} color={colors.onBrandTertiary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text style={s.name} numberOfLines={1}>{p.name}</Text>
                      {p.pinned ? <Icon name="pin" size={14} color={colors.brandPrimary} /> : null}
                    </View>
                    {p.description ? <Muted numberOfLines={1}>{p.description}</Muted> : <Muted>Created {fmtDate(p.created_at)}</Muted>}
                  </View>
                  <Icon name="chevron-forward" size={18} color={colors.muted} />
                </View>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 26 },
  icon: { width: 44, height: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  name: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 16 },
}));
