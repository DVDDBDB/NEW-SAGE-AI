import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";

import { api } from "@/src/api";
import { calendarLabel } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Body, Card, EmptyState, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

type Seg = "incoming" | "outgoing";

const STATUS_TONE: Record<string, any> = {
  sent: "warning", accepted: "success", declined: "neutral",
  maybe: "info", in_progress: "info", completed: "success",
};

export default function Shares() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const [seg, setSeg] = useState<Seg>("incoming");

  const { data, refetch, isRefetching } = useQuery<any>({ queryKey: ["shares"], queryFn: () => api.get("/shares") });

  const respond = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => api.post(`/shares/${id}/respond`, { action }),
    onSuccess: (_r, v) => {
      qc.invalidateQueries({ queryKey: ["shares"] });
      qc.invalidateQueries();
      toast.show(`Marked ${v.action.replace("_", " ")}`, "success");
    },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  const list = seg === "incoming" ? data?.incoming ?? [] : data?.outgoing ?? [];

  const when = (p: any) => calendarLabel(p?.due_at || p?.start_at || p?.remind_at);

  return (
    <View style={s.root}>
      <ScreenHeader title="Shared with friends" onBack={() => router.back()} />
      <View style={s.segment}>
        {(["incoming", "outgoing"] as Seg[]).map((t) => (
          <Pressable key={t} testID={`shares-seg-${t}`} onPress={() => setSeg(t)} style={[s.segBtn, seg === t && { backgroundColor: colors.brandPrimary }]}>
            <Text style={[s.segText, { color: seg === t ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>
              {t === "incoming" ? "Received" : "Sent"}
            </Text>
          </Pressable>
        ))}
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {list.length === 0 ? (
          <EmptyState icon="paper-plane-outline" title={seg === "incoming" ? "Nothing shared with you" : "You haven't shared anything"} subtitle={seg === "incoming" ? "Tasks and events friends send you appear here." : "Ask Sage to send a task or event to a friend."} />
        ) : (
          list.map((sh: any) => {
            const icon: IoniconName = sh.type === "task" ? "checkbox" : "calendar";
            return (
              <Card key={sh.id} testID={`share-${sh.id}`}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <View style={[s.kind, { backgroundColor: colors.brandTertiary }]}>
                    <Icon name={icon} size={18} color={colors.onBrandTertiary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.title} numberOfLines={2}>{sh.payload?.title || "Untitled"}</Text>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                      <Text style={s.tag}>{sh.type}</Text>
                      {when(sh.payload) ? <Muted style={{ fontSize: 12 }}>· {when(sh.payload)}</Muted> : null}
                      <Badge label={String(sh.status).replace("_", " ")} tone={STATUS_TONE[sh.status] ?? "neutral"} />
                    </View>
                    {seg === "incoming" && sh.sender_name ? <Muted style={{ fontSize: 12, marginTop: 2 }}>from {sh.sender_name}</Muted> : null}
                    {seg === "outgoing" ? <Muted style={{ fontSize: 12, marginTop: 2 }}>to {sh.recipient_name || "friend"}</Muted> : null}
                  </View>
                </View>

                {seg === "incoming" && sh.status === "sent" ? (
                  <View style={s.actions}>
                    <Pressable testID={`share-decline-${sh.id}`} onPress={() => respond.mutate({ id: sh.id, action: "decline" })} style={[s.act, { backgroundColor: colors.surfaceTertiary }]}>
                      <Text style={[s.actText, { color: colors.onSurface }]}>Decline</Text>
                    </Pressable>
                    {sh.type === "event" ? (
                      <Pressable testID={`share-maybe-${sh.id}`} onPress={() => respond.mutate({ id: sh.id, action: "maybe" })} style={[s.act, { backgroundColor: colors.surfaceTertiary }]}>
                        <Text style={[s.actText, { color: colors.onSurface }]}>Maybe</Text>
                      </Pressable>
                    ) : null}
                    <Pressable testID={`share-accept-${sh.id}`} onPress={() => respond.mutate({ id: sh.id, action: "accept" })} style={[s.act, { backgroundColor: colors.brandPrimary }]}>
                      <Text style={[s.actText, { color: colors.onBrandPrimary }]}>Accept</Text>
                    </Pressable>
                  </View>
                ) : null}

                {seg === "incoming" && sh.status === "accepted" && sh.type === "task" ? (
                  <View style={s.actions}>
                    <Pressable testID={`share-progress-${sh.id}`} onPress={() => respond.mutate({ id: sh.id, action: "in_progress" })} style={[s.act, { backgroundColor: colors.surfaceTertiary }]}>
                      <Text style={[s.actText, { color: colors.onSurface }]}>In progress</Text>
                    </Pressable>
                    <Pressable testID={`share-complete-${sh.id}`} onPress={() => respond.mutate({ id: sh.id, action: "complete" })} style={[s.act, { backgroundColor: colors.brandPrimary }]}>
                      <Text style={[s.actText, { color: colors.onBrandPrimary }]}>Complete</Text>
                    </Pressable>
                  </View>
                ) : null}
              </Card>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  segment: { flexDirection: "row", backgroundColor: colors.surfaceTertiary, borderRadius: radius.md, padding: 4, gap: 4, marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  segBtn: { flex: 1, paddingVertical: 9, borderRadius: radius.sm, alignItems: "center" },
  segText: { fontFamily: fonts.semibold, fontSize: 13 },
  kind: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  title: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  tag: { color: colors.brandPrimary, fontFamily: fonts.semibold, fontSize: 12, textTransform: "capitalize" },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  act: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 11, borderRadius: radius.md },
  actText: { fontFamily: fonts.semibold, fontSize: 14 },
}));
