import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { fromNow, remainingLabel } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Card, Chip, ChipRow, EmptyState, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { useToast } from "@/src/ui/toast";

type Tab = "reviews" | "notifications";
type RStatus = "pending" | "APPROVED" | "REJECTED";

const KIND_ICON: Record<string, IoniconName> = { task: "checkbox", event: "calendar", reminder: "alarm" };

export default function Inbox() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("reviews");
  const [rstatus, setRstatus] = useState<RStatus>("pending");

  const reviews = useQuery<any[]>({ queryKey: ["reviews", rstatus], queryFn: () => api.get(`/reviews?status=${rstatus}`) });
  const notifications = useQuery<any[]>({ queryKey: ["notifications"], queryFn: () => api.get("/notifications") });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ["reviews"] });
    qc.invalidateQueries({ queryKey: ["home"] });
    qc.invalidateQueries({ queryKey: ["tasks"] });
    qc.invalidateQueries({ queryKey: ["events"] });
    qc.invalidateQueries({ queryKey: ["reminders"] });
  };

  const approve = useMutation({
    mutationFn: (id: string) => api.post(`/reviews/${id}/approve`),
    onSuccess: () => { invalidateAll(); toast.show("Approved", "success"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });
  const reject = useMutation({
    mutationFn: (id: string) => api.post(`/reviews/${id}/reject`),
    onSuccess: () => { invalidateAll(); toast.show("Rejected", "info"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });
  const markRead = useMutation({
    mutationFn: (id: string) => api.post(`/notifications/${id}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const statusBadge = (st: string) => {
    if (st === "PENDING_REVIEW") return <Badge label="Pending" tone="warning" />;
    if (st === "NEEDS_ATTENTION") return <Badge label="Needs attention" tone="error" />;
    if (st === "APPROVED") return <Badge label="Approved" tone="success" />;
    if (st === "REJECTED") return <Badge label="Rejected" tone="neutral" />;
    return <Badge label={st} />;
  };

  const unread = (notifications.data ?? []).filter((n) => !n.read).length;

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <Text style={s.title}>Inbox</Text>
        <View style={s.segment}>
          <Pressable testID="seg-reviews" onPress={() => setTab("reviews")} style={[s.segBtn, tab === "reviews" && { backgroundColor: colors.brandPrimary }]}>
            <Text style={[s.segText, { color: tab === "reviews" ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>Reviews</Text>
          </Pressable>
          <Pressable testID="seg-notifications" onPress={() => setTab("notifications")} style={[s.segBtn, tab === "notifications" && { backgroundColor: colors.brandPrimary }]}>
            <Text style={[s.segText, { color: tab === "notifications" ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>
              Alerts{unread ? ` (${unread})` : ""}
            </Text>
          </Pressable>
        </View>
      </View>

      {tab === "reviews" ? (
        <View style={s.chipWrap}>
          <ChipRow>
            <Chip label="Pending" active={rstatus === "pending"} onPress={() => setRstatus("pending")} testID="rfilter-pending" />
            <Chip label="Approved" active={rstatus === "APPROVED"} onPress={() => setRstatus("APPROVED")} testID="rfilter-approved" />
            <Chip label="Rejected" active={rstatus === "REJECTED"} onPress={() => setRstatus("REJECTED")} testID="rfilter-rejected" />
          </ChipRow>
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxxl }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={tab === "reviews" ? reviews.isRefetching : notifications.isRefetching}
            onRefresh={() => (tab === "reviews" ? reviews.refetch() : notifications.refetch())}
            tintColor={colors.brandPrimary}
          />
        }
      >
        {tab === "reviews" ? (
          (reviews.data ?? []).length === 0 ? (
            <EmptyState icon="shield-checkmark-outline" title="You're all caught up" subtitle="AI-suggested tasks, events and reminders will appear here for your review." />
          ) : (
            <View style={{ gap: spacing.md }}>
              {(reviews.data ?? []).map((r) => {
                const pending = r.status === "PENDING_REVIEW" || r.status === "NEEDS_ATTENTION";
                return (
                  <Card key={r.id} testID={`review-${r.id}`}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <View style={[s.kind, { backgroundColor: colors.surfaceTertiary }]}>
                        <Icon name={KIND_ICON[r.kind] ?? "sparkles"} size={18} color={colors.brandPrimary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.rTitle} numberOfLines={2}>{r.title}</Text>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
                          {statusBadge(r.status)}
                          <Muted style={{ fontSize: 11 }}>· {r.source} · {Math.round((r.confidence ?? 0) * 100)}%</Muted>
                        </View>
                      </View>
                    </View>
                    {r.reasons && r.reasons.length ? (
                      <View style={s.reason}>
                        <Icon name="alert-circle" size={14} color={colors.error} />
                        <Muted style={{ flex: 1, color: colors.error }}>{r.reasons[0]}</Muted>
                      </View>
                    ) : r.auto_approve_at && r.status === "PENDING_REVIEW" ? (
                      <Countdown iso={r.auto_approve_at} />
                    ) : null}
                    {pending ? (
                      <View style={s.actions}>
                        <Pressable testID={`reject-${r.id}`} onPress={() => reject.mutate(r.id)} style={[s.actBtn, { backgroundColor: colors.surfaceTertiary }]}>
                          <Icon name="close" size={16} color={colors.onSurface} />
                          <Text style={[s.actText, { color: colors.onSurface }]}>Reject</Text>
                        </Pressable>
                        <Pressable testID={`edit-${r.id}`} onPress={() => router.push(`/review/${r.id}`)} style={[s.actBtn, { backgroundColor: colors.surfaceTertiary }]}>
                          <Icon name="create-outline" size={16} color={colors.onSurface} />
                          <Text style={[s.actText, { color: colors.onSurface }]}>Edit</Text>
                        </Pressable>
                        <Pressable testID={`approve-${r.id}`} onPress={() => approve.mutate(r.id)} style={[s.actBtn, { backgroundColor: colors.brandPrimary }]}>
                          <Icon name="checkmark" size={16} color={colors.onBrandPrimary} />
                          <Text style={[s.actText, { color: colors.onBrandPrimary }]}>Approve</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </Card>
                );
              })}
            </View>
          )
        ) : (notifications.data ?? []).length === 0 ? (
          <EmptyState icon="notifications-outline" title="No notifications" subtitle="Reminders, invites and updates will show up here." />
        ) : (
          <View style={{ gap: spacing.sm }}>
            {(notifications.data ?? []).map((n) => (
              <Card key={n.id} testID={`notif-${n.id}`} onPress={() => { if (!n.read) markRead.mutate(n.id); const url = n.data?.action_url; if (url) router.push(url as any); }} style={!n.read ? { borderColor: colors.brandPrimary } : undefined}>
                <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
                  {!n.read ? <View style={s.unreadDot} /> : <View style={{ width: 8 }} />}
                  <View style={{ flex: 1 }}>
                    <Text style={s.rTitle}>{n.title}</Text>
                    {n.body ? <Muted style={{ marginTop: 2 }}>{n.body}</Muted> : null}
                    <Muted style={{ marginTop: 4, fontSize: 11 }}>{fromNow(n.created_at)}</Muted>
                  </View>
                </View>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function Countdown({ iso }: { iso: string }) {
  const { colors } = useTheme();
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(id);
  }, []);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 }}>
      <Icon name="time-outline" size={14} color={colors.muted} />
      <Muted style={{ fontSize: 12 }}>Auto-adds in {remainingLabel(iso)}</Muted>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.md },
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 26 },
  segment: { flexDirection: "row", backgroundColor: colors.surfaceTertiary, borderRadius: radius.md, padding: 4, gap: 4 },
  segBtn: { flex: 1, paddingVertical: 9, borderRadius: radius.sm, alignItems: "center" },
  segText: { fontFamily: fonts.semibold, fontSize: 13 },
  chipWrap: { paddingBottom: spacing.sm },
  kind: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  rTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  reason: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  actBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 11, borderRadius: radius.md },
  actText: { fontFamily: fonts.semibold, fontSize: 14 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brandPrimary, marginTop: 6 },
}));
