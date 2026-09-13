import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as ExpoLinking from "expo-linking";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, ScrollView, Share, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/src/api";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Button, Card, Chip, EmptyState, Input, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

export default function Friends() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const [mode, setMode] = useState<"phone" | "email">("phone");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  const { data } = useQuery<any>({ queryKey: ["friends"], queryFn: () => api.get("/friends") });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["friends"] });

  const add = useMutation({
    mutationFn: () => api.post<any>("/friends/request", mode === "phone" ? { phone: phone.trim() } : { email: email.trim() }),
    onSuccess: (res: any) => {
      if (res?.invite) {
        const num = String(res.phone || phone).replace(/[^\d]/g, "");
        const text = res.text || "Join me on Sage!";
        if (num) Linking.openURL(`https://wa.me/${num}?text=${encodeURIComponent(text)}`).catch(() => Share.share({ message: text }));
        else Share.share({ message: text });
        toast.show("Not on Sage yet — sent an invite", "info");
      } else {
        toast.show("Request sent", "success");
      }
      setEmail(""); setPhone(""); invalidate();
    },
    onError: (e: any) => toast.show(e instanceof ApiError ? e.message : "Failed", "error"),
  });
  const respond = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => api.post(`/friends/${id}/respond`, { action }),
    onSuccess: () => { invalidate(); },
  });
  const remove = useMutation({ mutationFn: (id: string) => api.del(`/friends/${id}`), onSuccess: invalidate });

  const shareRequest = async (id: string) => {
    const url = ExpoLinking.createURL(`/friend-request/${id}`);
    try {
      await Share.share({ message: `Accept my friend request on Sage: ${url}` });
    } catch {
      // cancelled
    }
  };

  const Person = ({ item, actions }: { item: any; actions?: React.ReactNode }) => (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={[s.avatar, { backgroundColor: colors.brandTertiary }]}>
          <Text style={{ color: colors.onBrandTertiary, fontFamily: fonts.bold }}>{(item.user.name || item.user.email || "?").charAt(0).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.name}>{item.user.name || item.user.email}</Text>
          <Muted style={{ fontSize: 12 }}>{item.user.email}</Muted>
        </View>
        {actions}
      </View>
    </Card>
  );

  return (
    <View style={s.root}>
      <ScreenHeader title="Sage Friends" onBack={() => router.back()} />
      <KeyboardAwareScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xxl, gap: spacing.lg }} bottomOffset={20} keyboardShouldPersistTaps="handled">
        <Card>
          <Text style={s.section}>Add a friend</Text>
          <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm }}>
            <Chip label="By phone" active={mode === "phone"} onPress={() => setMode("phone")} testID="friend-mode-phone" />
            <Chip label="By email" active={mode === "email"} onPress={() => setMode("email")} testID="friend-mode-email" />
          </View>
          <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm, alignItems: "flex-end" }}>
            <View style={{ flex: 1 }}>
              {mode === "phone" ? (
                <Input testID="friend-phone" value={phone} onChangeText={setPhone} placeholder="+91 98765 43210" keyboardType="phone-pad" />
              ) : (
                <Input testID="friend-email" value={email} onChangeText={setEmail} placeholder="Their Sage email" keyboardType="email-address" autoCapitalize="none" />
              )}
            </View>
            <Button testID="friend-add" title="Add" onPress={() => add.mutate()} loading={add.isPending} />
          </View>
          <Muted style={{ fontSize: 12, marginTop: spacing.sm }}>
            {mode === "phone"
              ? "We'll connect you if they're on Sage, or send a WhatsApp invite if not."
              : "Send a request to a friend already on Sage."}
          </Muted>
        </Card>

        {data?.incoming?.length ? (
          <View>
            <Text style={s.section}>Requests</Text>
            <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
              {data.incoming.map((f: any) => (
                <Person key={f.id} item={f} actions={
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    <Pressable testID={`friend-accept-${f.id}`} onPress={() => respond.mutate({ id: f.id, action: "accept" })} style={[s.iconBtn, { backgroundColor: colors.brandPrimary }]}>
                      <Icon name="checkmark" size={16} color={colors.onBrandPrimary} />
                    </Pressable>
                    <Pressable testID={`friend-decline-${f.id}`} onPress={() => respond.mutate({ id: f.id, action: "decline" })} style={[s.iconBtn, { backgroundColor: colors.surfaceTertiary }]}>
                      <Icon name="close" size={16} color={colors.onSurface} />
                    </Pressable>
                  </View>
                } />
              ))}
            </View>
          </View>
        ) : null}

        <View>
          <Text style={s.section}>Friends</Text>
          {data?.friends?.length ? (
            <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
              {data.friends.map((f: any) => (
                <Person key={f.id} item={f} actions={
                  <Pressable testID={`friend-remove-${f.id}`} onPress={() => remove.mutate(f.id)} style={[s.iconBtn, { backgroundColor: colors.surfaceTertiary }]}>
                    <Icon name="trash-outline" size={16} color={colors.error} />
                  </Pressable>
                } />
              ))}
            </View>
          ) : (
            <View style={{ marginTop: spacing.sm }}>
              <EmptyState icon="people-outline" title="No friends yet" subtitle="Add friends by their Sage email to share tasks, events and notes." />
            </View>
          )}
        </View>

        {data?.outgoing?.length ? (
          <View>
            <Text style={s.section}>Pending sent</Text>
            <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
              {data.outgoing.map((f: any) => (
                <Person key={f.id} item={f} actions={
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Muted style={{ fontSize: 12 }}>Pending</Muted>
                    <Pressable testID={`friend-share-${f.id}`} onPress={() => shareRequest(f.id)} hitSlop={8} style={[s.iconBtn, { backgroundColor: colors.surfaceTertiary }]}>
                      <Icon name="share-outline" size={16} color={colors.brandPrimary} />
                    </Pressable>
                  </View>
                } />
              ))}
            </View>
          </View>
        ) : null}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  section: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  name: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  iconBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
}));
