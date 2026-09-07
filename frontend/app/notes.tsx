import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { api } from "@/src/api";
import { fromNow } from "@/src/format";
import { fonts, makeStyles, spacing, useTheme } from "@/src/theme";
import { Card, EmptyState, Muted } from "@/src/ui/kit";
import { HeaderIconButton, ScreenHeader } from "@/src/ui/screen";

export default function Notes() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { data, refetch, isRefetching, isLoading } = useQuery<any[]>({ queryKey: ["notes"], queryFn: () => api.get("/notes") });

  return (
    <View style={s.root}>
      <ScreenHeader title="Notes" onBack={() => router.back()} right={<HeaderIconButton icon="add" testID="new-note" onPress={() => router.push("/add-item?type=note")} />} />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {!isLoading && (!data || data.length === 0) ? (
          <EmptyState icon="create-outline" title="No notes yet" subtitle="Capture ideas. Sage can summarize them or turn them into tasks and events." />
        ) : (
          (data ?? []).map((n) => (
            <Card key={n.id} testID={`note-${n.id}`} onPress={() => router.push(`/note/${n.id}`)}>
              <Text style={s.title} numberOfLines={1}>{n.title || "Untitled note"}</Text>
              {n.body ? <Muted numberOfLines={2} style={{ marginTop: 4 }}>{n.body}</Muted> : null}
              <Muted style={{ marginTop: 8, fontSize: 11 }}>Edited {fromNow(n.updated_at)}</Muted>
            </Card>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  title: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 16 },
}));
