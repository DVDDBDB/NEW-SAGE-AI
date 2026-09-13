import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Text, View } from "react-native";

import { api, ApiError } from "@/src/api";
import { fonts, makeStyles, spacing, useTheme } from "@/src/theme";
import { Badge, Body, Button, Card, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

export default function FriendRequest() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, isLoading, error } = useQuery<any>({
    queryKey: ["friend-request", id],
    queryFn: () => api.get(`/friends/${id}`),
    retry: false,
  });

  const respond = useMutation({
    mutationFn: (action: string) => api.post(`/friends/${id}/respond`, { action }),
    onSuccess: (_r, action) => {
      qc.invalidateQueries({ queryKey: ["friends"] });
      qc.invalidateQueries({ queryKey: ["friend-request", id] });
      qc.invalidateQueries({ queryKey: ["contacts"] });
      toast.show(action === "accept" ? "You're now connected" : action === "block" ? "Blocked" : "Declined", action === "accept" ? "success" : "info");
      router.replace("/friends");
    },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  const goHome = () => router.replace("/(tabs)/home");

  if (isLoading) {
    return (
      <View style={s.root}>
        <ScreenHeader title="Friend request" onBack={goHome} />
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 40 }} />
      </View>
    );
  }

  if (error || !data) {
    const msg = error instanceof ApiError ? error.message : "This friend request link is invalid or has expired.";
    return (
      <View style={s.root}>
        <ScreenHeader title="Friend request" onBack={goHome} />
        <View style={s.center}>
          <Icon name="alert-circle-outline" size={40} color={colors.muted} />
          <Text style={s.title}>Can&apos;t open this request</Text>
          <Muted style={{ textAlign: "center" }}>{msg}</Muted>
          <Button testID="fr-home" title="Go to Home" onPress={goHome} style={{ marginTop: spacing.md }} />
        </View>
      </View>
    );
  }

  const person = data.user || {};
  const initial = (person.name || person.email || "?").charAt(0).toUpperCase();
  const pending = data.status === "pending";
  const canRespond = pending && data.is_recipient;

  return (
    <View style={s.root}>
      <ScreenHeader title="Friend request" onBack={goHome} />
      <View style={{ padding: spacing.lg, gap: spacing.lg }}>
        <Card>
          <View style={{ alignItems: "center", gap: 10, paddingVertical: spacing.md }}>
            <View style={[s.avatar, { backgroundColor: colors.brandTertiary }]}>
              <Text style={{ color: colors.onBrandTertiary, fontFamily: fonts.bold, fontSize: 26 }}>{initial}</Text>
            </View>
            <Text style={s.name}>{person.name || person.email}</Text>
            {person.email ? <Muted>{person.email}</Muted> : null}
            {data.status === "accepted" ? <Badge label="Connected" tone="success" /> : null}
            {data.status === "declined" ? <Badge label="Declined" tone="neutral" /> : null}
            {data.status === "blocked" ? <Badge label="Blocked" tone="error" /> : null}
          </View>

          {canRespond ? (
            <Body style={{ textAlign: "center", marginBottom: spacing.md }}>
              {person.name || "This person"} wants to connect with you on Sage.
            </Body>
          ) : data.is_requester && pending ? (
            <Muted style={{ textAlign: "center" }}>Your request is pending. We&apos;ll let you know when they respond.</Muted>
          ) : data.status === "accepted" ? (
            <Muted style={{ textAlign: "center" }}>You and {person.name || "this person"} are already friends.</Muted>
          ) : (
            <Muted style={{ textAlign: "center" }}>This request is no longer pending.</Muted>
          )}

          {canRespond ? (
            <View style={{ gap: spacing.sm }}>
              <Button testID="fr-accept" title="Accept" icon="checkmark" onPress={() => respond.mutate("accept")} loading={respond.isPending} />
              <View style={{ flexDirection: "row", gap: spacing.sm }}>
                <Button testID="fr-decline" title="Decline" variant="secondary" onPress={() => respond.mutate("decline")} style={{ flex: 1 }} />
                <Button testID="fr-block" title="Block" variant="danger" onPress={() => respond.mutate("block")} style={{ flex: 1 }} />
              </View>
            </View>
          ) : (
            <Button testID="fr-view-friends" title="View friends" variant="secondary" onPress={() => router.replace("/friends")} />
          )}
        </Card>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  center: { alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: 8, marginTop: spacing.xxl },
  title: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 17, marginTop: spacing.sm },
  avatar: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" },
  name: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 20 },
}));
