import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { api } from "@/src/api";
import { fmtDate, fmtDateTime } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Card, EmptyState, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { HeaderIconButton, ScreenHeader } from "@/src/ui/screen";

export default function Meetings() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { data, refetch, isRefetching, isLoading } = useQuery<any[]>({ queryKey: ["meetings"], queryFn: () => api.get("/meetings") });

  const statusTone = (st: string) => (st === "ready" ? "success" : st === "processing" ? "warning" : st === "failed" ? "error" : "neutral");

  return (
    <View style={s.root}>
      <ScreenHeader title="Meetings" onBack={() => router.back()} right={<HeaderIconButton icon="add" testID="new-meeting" onPress={() => router.push("/meeting-record")} />} />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {!isLoading && (!data || data.length === 0) ? (
          <EmptyState icon="recording-outline" title="No meetings yet" subtitle="Record a meeting and Sage will transcribe and summarize it for you." />
        ) : (
          (data ?? []).map((m) => (
            <Card key={m.id} testID={`meeting-${m.id}`} onPress={() => router.push(`/meeting/${m.id}`)}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={[s.icon, { backgroundColor: colors.brandTertiary }]}>
                  <Icon name="mic" size={20} color={colors.onBrandTertiary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.title} numberOfLines={1}>{m.title}</Text>
                  <Muted style={{ fontSize: 12 }}>{fmtDateTime(m.created_at)}</Muted>
                  {m.file_deleted ? (
                    <Muted style={{ fontSize: 11, color: colors.muted }}>Recording removed after 30 days</Muted>
                  ) : m.expires_at && m.audio_path && !m.kept ? (
                    <Muted style={{ fontSize: 11, color: colors.warning }}>Recording expires {fmtDate(m.expires_at)}</Muted>
                  ) : m.kept ? (
                    <Muted style={{ fontSize: 11, color: colors.brandPrimary }}>Kept</Muted>
                  ) : null}
                </View>
                <Badge label={m.status} tone={statusTone(m.status) as any} />
              </View>
              {m.summary_short ? <Muted numberOfLines={2} style={{ marginTop: 8 }}>{m.summary_short}</Muted> : null}
            </Card>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  icon: { width: 44, height: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  title: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
}));
