import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Contacts from "expo-contacts";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Linking, Platform, Pressable, RefreshControl, ScrollView, Share, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Button, Card, EmptyState, Input, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { HeaderIconButton, ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

type Filter = "all" | "favorite" | "device" | "google" | "sage" | "friend" | "hidden";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "favorite", label: "Favorites" },
  { key: "friend", label: "Friends" },
  { key: "sage", label: "On Sage" },
  { key: "device", label: "Device" },
  { key: "google", label: "Google" },
  { key: "hidden", label: "Hidden" },
];

const STATUS_LABEL: Record<string, string> = {
  friend: "Sage Friend", on_sage: "On Sage", request_sent: "Request Sent",
  request_received: "Wants to connect", invite: "Invite",
};

export default function ContactsScreen() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState(false);
  const [nn, setNn] = useState(""); const [np, setNp] = useState(""); const [ne, setNe] = useState("");

  const source = filter === "device" ? "device" : filter === "google" ? "google" : undefined;
  const hidden = filter === "hidden";
  const { data, refetch, isRefetching, isLoading } = useQuery<any[]>({
    queryKey: ["contacts", q, filter],
    queryFn: () => api.get(`/contacts?q=${encodeURIComponent(q)}${source ? `&source=${source}` : ""}${filter === "favorite" ? "&favorite=true" : ""}${hidden ? "&hidden=true" : ""}`),
  });

  const rows = (data ?? []).filter((c) => (hidden ? true : filter === "friend" ? c.sage_status === "friend" : filter === "sage" ? (c.sage_status === "on_sage" || c.sage_status === "friend") : true));

  const invalidate = () => qc.invalidateQueries({ queryKey: ["contacts"] });

  const addManual = useMutation({
    mutationFn: () => api.post("/contacts", { name: nn.trim(), phone: np.trim(), email: ne.trim(), source: "manual" }),
    onSuccess: () => { setNn(""); setNp(""); setNe(""); setAdding(false); invalidate(); toast.show("Contact added", "success"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });
  const favorite = useMutation({
    mutationFn: ({ id, v }: { id: string; v: boolean }) => api.patch(`/contacts/${id}`, { favorite: v }),
    onSuccess: invalidate,
  });
  const addFriend = useMutation({
    mutationFn: (email: string) => api.post("/friends/request", { email }),
    onSuccess: () => { invalidate(); qc.invalidateQueries({ queryKey: ["friends"] }); toast.show("Friend request sent", "success"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });
  const removeContact = useMutation({
    mutationFn: (id: string) => api.del(`/contacts/${id}`),
    onSuccess: (res: any) => { invalidate(); toast.show(res?.hidden ? "Hidden from Sage" : "Contact removed", "success"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });
  const restoreContact = useMutation({
    mutationFn: (id: string) => api.post(`/contacts/${id}/restore`),
    onSuccess: () => { invalidate(); toast.show("Contact restored", "success"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  const confirmRemove = (c: any) => {
    const synced = c.source === "google" || c.source === "device";
    const title = synced ? "Hide contact?" : "Remove contact?";
    const message = synced
      ? `"${c.name || c.phone}" will be hidden from Sage and won't reappear on the next sync. It stays in your ${c.source === "google" ? "Google" : "device"} account. Your meetings, tasks and messages are untouched.`
      : `"${c.name || c.phone}" will be removed from Sage. Your meetings, tasks and messages are untouched.`;
    if (Platform.OS === "web") {
      if ((globalThis as any).confirm?.(`${title}\n\n${message}`)) removeContact.mutate(c.id);
      return;
    }
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      { text: synced ? "Hide" : "Remove", style: "destructive", onPress: () => removeContact.mutate(c.id) },
    ]);
  };

  const importDevice = async () => {
    if (Platform.OS === "web") { toast.show("Device contacts import works on the mobile app", "info"); return; }
    const perm = await Contacts.getPermissionsAsync();
    const granted = perm.granted ? perm : perm.canAskAgain ? await Contacts.requestPermissionsAsync() : perm;
    if (!granted.granted) {
      toast.show("Allow contacts access to import", "error");
      Linking.openSettings().catch(() => {});
      return;
    }
    const { data: devContacts } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Emails] });
    const payload = devContacts.map((c) => ({
      name: c.name || "", external_id: c.id,
      phone: c.phoneNumbers?.[0]?.number ?? "", email: c.emails?.[0]?.email ?? "",
    })).filter((c) => c.name || c.phone || c.email);
    if (!payload.length) { toast.show("No contacts found on device", "info"); return; }
    const res = await api.post<{ imported: number; updated: number }>("/contacts/import", { contacts: payload, source: "device" });
    invalidate();
    toast.show(`Imported ${res.imported}, updated ${res.updated}`, "success");
  };

  const invite = async (c: any) => {
    try {
      const res = await api.post<{ text: string; link: string }>("/invites", { contact_id: c.id, name: c.name, phone: c.phone });
      const phone = String(c.phone || "").replace(/[^\d]/g, "");
      if (phone) {
        const url = `https://wa.me/${phone}?text=${encodeURIComponent(res.text)}`;
        Linking.openURL(url).catch(() => Share.share({ message: res.text }));
      } else {
        Share.share({ message: res.text });
      }
    } catch (e: any) {
      toast.show(e?.message ?? "Failed to create invite", "error");
    }
  };

  const openUrl = (url: string, err: string) => Linking.openURL(url).catch(() => toast.show(err, "error"));
  const digits = (p: string) => String(p || "").replace(/[^\d+]/g, "");

  return (
    <View style={s.root}>
      <ScreenHeader
        title="Contacts"
        onBack={() => router.back()}
        right={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <HeaderIconButton icon="cloud-download-outline" testID="contacts-import" onPress={importDevice} />
            <HeaderIconButton icon="add" testID="contacts-add" onPress={() => setAdding((v) => !v)} />
          </View>
        }
      />

      <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
        <Input testID="contacts-search" value={q} onChangeText={setQ} placeholder="Search contacts" autoCapitalize="none" />
        {adding ? (
          <Card testID="contacts-add-form">
            <Input label="Name" value={nn} onChangeText={setNn} placeholder="Full name" />
            <View style={{ height: spacing.sm }} />
            <Input label="Phone" value={np} onChangeText={setNp} placeholder="+91…" keyboardType="phone-pad" />
            <View style={{ height: spacing.sm }} />
            <Input label="Email" value={ne} onChangeText={setNe} placeholder="name@email.com" autoCapitalize="none" keyboardType="email-address" />
            <Button testID="contacts-add-save" title="Add contact" onPress={() => addManual.mutate()} loading={addManual.isPending} style={{ marginTop: spacing.md }} />
          </Card>
        ) : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: spacing.sm }}>
          {FILTERS.map((f) => (
            <Pressable key={f.key} testID={`contacts-filter-${f.key}`} onPress={() => setFilter(f.key)} style={[s.chip, filter === f.key && { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }]}>
              <Text style={[s.chipText, { color: filter === f.key ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>{f.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: insets.bottom + spacing.xxl, gap: spacing.sm }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {!isLoading && rows.length === 0 ? (
          <EmptyState icon="people-outline" title="No contacts" subtitle="Add a contact, or import from your device to get started." />
        ) : (
          rows.map((c) => (
            <Card key={c.id} testID={`contact-${c.id}`}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={[s.avatar, { backgroundColor: colors.brandTertiary }]}>
                  <Text style={{ color: colors.onBrandTertiary, fontFamily: fonts.bold }}>{(c.name || c.phone || c.email || "?").charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.name} numberOfLines={1}>{c.name || c.phone || c.email}</Text>
                  <Muted style={{ fontSize: 12 }} numberOfLines={1}>{[c.phone, c.email].filter(Boolean).join(" · ")}</Muted>
                </View>
                <View style={{ alignItems: "flex-end", gap: 4 }}>
                  <Badge label={STATUS_LABEL[c.sage_status] ?? "Invite"} tone={c.sage_status === "friend" ? "success" : c.sage_status === "on_sage" ? "brand" : "warning"} />
                  <Pressable testID={`contact-fav-${c.id}`} onPress={() => favorite.mutate({ id: c.id, v: !c.favorite })} hitSlop={8}>
                    <Icon name={c.favorite ? "star" : "star-outline"} size={16} color={c.favorite ? colors.warning : colors.muted} />
                  </Pressable>
                </View>
              </View>
              <View style={s.actions}>
                <ActionBtn icon="logo-whatsapp" testID={`contact-wa-${c.id}`} disabled={!c.phone} onPress={() => openUrl(`https://wa.me/${digits(c.phone).replace("+", "")}`, "No WhatsApp")} />
                <ActionBtn icon="chatbox-outline" testID={`contact-sms-${c.id}`} disabled={!c.phone} onPress={() => openUrl(`sms:${digits(c.phone)}`, "Cannot open SMS")} />
                <ActionBtn icon="call-outline" testID={`contact-call-${c.id}`} disabled={!c.phone} onPress={() => openUrl(`tel:${digits(c.phone)}`, "Cannot dial")} />
                <ActionBtn icon="mail-outline" testID={`contact-email-${c.id}`} disabled={!c.email} onPress={() => openUrl(`mailto:${c.email}`, "Cannot open email")} />
                {c.sage_status === "on_sage" ? (
                  <ActionBtn icon="person-add-outline" testID={`contact-friend-${c.id}`} onPress={() => addFriend.mutate(c.email)} />
                ) : c.sage_status === "friend" ? null : (
                  <ActionBtn icon="paper-plane-outline" testID={`contact-invite-${c.id}`} onPress={() => invite(c)} />
                )}
                {hidden ? (
                  <ActionBtn icon="refresh-outline" testID={`contact-restore-${c.id}`} onPress={() => restoreContact.mutate(c.id)} />
                ) : (
                  <ActionBtn icon="trash-outline" danger testID={`contact-remove-${c.id}`} onPress={() => confirmRemove(c)} />
                )}
              </View>
            </Card>
          ))
        )}
      </ScrollView>
    </View>
  );
}

function ActionBtn({ icon, onPress, disabled, testID, danger }: { icon: IoniconName; onPress: () => void; disabled?: boolean; testID?: string; danger?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={disabled ? undefined : onPress} style={[s.action, { opacity: disabled ? 0.35 : 1 }]}>
      <Icon name={icon} size={18} color={danger ? colors.error : colors.brandPrimary} />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary, borderWidth: 1, borderColor: colors.border },
  chipText: { fontFamily: fonts.semibold, fontSize: 12.5 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  name: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md, flexWrap: "wrap" },
  action: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
}));
