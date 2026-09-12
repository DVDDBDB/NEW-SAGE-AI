import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { api } from "@/src/api";
import { fmtDate, fmtDateTime } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Card, EmptyState, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { HeaderIconButton, ScreenHeader } from "@/src/ui/screen";

export default function Documents() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { data, refetch, isRefetching, isLoading } = useQuery<any[]>({ queryKey: ["documents"], queryFn: () => api.get("/documents") });

  return (
    <View style={s.root}>
      <ScreenHeader title="Documents" onBack={() => router.back()} right={<HeaderIconButton icon="scan" testID="new-document" onPress={() => router.push("/document-scan")} />} />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {!isLoading && (!data || data.length === 0) ? (
          <EmptyState icon="document-text-outline" title="No documents" subtitle="Scan a bill, ticket or invoice and Sage extracts the details automatically." />
        ) : (
          (data ?? []).map((d) => (
            <Card key={d.id} testID={`document-${d.id}`} onPress={() => router.push(`/document/${d.id}`)}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={[s.icon, { backgroundColor: colors.brandTertiary }]}>
                  <Icon name="document-text" size={20} color={colors.onBrandTertiary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.title} numberOfLines={1}>{d.title}</Text>
                  <Muted style={{ fontSize: 12 }}>{fmtDateTime(d.created_at)}</Muted>
                  {d.file_deleted ? (
                    <Muted style={{ fontSize: 11, color: colors.muted }}>Original removed after 30 days</Muted>
                  ) : d.expires_at && !d.kept ? (
                    <Muted style={{ fontSize: 11, color: colors.warning }}>Expires {fmtDate(d.expires_at)}</Muted>
                  ) : d.kept ? (
                    <Muted style={{ fontSize: 11, color: colors.brandPrimary }}>Kept</Muted>
                  ) : null}
                </View>
                <Badge label={String(d.doc_type).replace(/_/g, " ")} tone="brand" />
              </View>
              {d.extracted && Object.keys(d.extracted).length ? (
                <View style={{ marginTop: spacing.sm, gap: 4 }}>
                  {Object.entries(d.extracted).slice(0, 4).map(([k, v]) => (
                    <View key={k} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                      <Muted style={{ fontSize: 12, textTransform: "capitalize" }}>{k.replace(/_/g, " ")}</Muted>
                      <Text style={s.val} numberOfLines={1}>{String(v)}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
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
  val: { flex: 1, textAlign: "right", color: colors.onSurface, fontFamily: fonts.medium, fontSize: 12 },
}));
