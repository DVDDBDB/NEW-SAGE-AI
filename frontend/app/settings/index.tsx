import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Pressable, ScrollView, Switch, Text, View } from "react-native";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { fonts, makeStyles, radius, saveThemeMode, spacing, useTheme, type ThemeMode } from "@/src/theme";
import { Badge, Button, Input, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

const PRIVACY_URL = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api/privacy`;


const REVIEW_OPTIONS = [
  { label: "Off", value: 0 },
  { label: "30m", value: 30 },
  { label: "1h", value: 60 },
  { label: "2h", value: 120 },
  { label: "4h", value: 240 },
  { label: "12h", value: 720 },
  { label: "24h", value: 1440 },
];

const LANGS = [
  { label: "Auto", value: "auto" },
  { label: "English", value: "en" },
  { label: "Hindi", value: "hi" },
  { label: "Gujarati", value: "gu" },
];

export default function Settings() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { user, setUser, logout } = useAuth();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState(user?.name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const settings = user?.settings ?? {};
  const themeMode = (settings.theme as ThemeMode) ?? "system";

  const saveProfile = async () => {
    try {
      const updated = await api.patch("/auth/me", { name: name.trim(), phone: phone.trim() });
      setUser(updated as any);
      toast.show("Profile saved", "success");
    } catch {
      toast.show("Could not save profile", "error");
    }
  };

  const patch = async (key: string, value: any) => {
    try {
      const updated = await api.patch("/auth/settings", { settings: { [key]: value } });
      setUser(updated as any);
    } catch {
      toast.show("Could not save setting", "error");
    }
  };

  const changeTheme = (m: ThemeMode) => {
    saveThemeMode(m);
    patch("theme", m);
  };

  const doExport = async () => {
    try {
      await api.get("/auth/export");
      toast.show("Your data export is ready", "success");
    } catch {
      toast.show("Export failed", "error");
    }
  };

  const doDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      toast.show("Tap again to permanently deactivate", "info");
      setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    try {
      await api.post("/auth/delete-account");
      await logout();
      router.replace("/(auth)/login");
    } catch {
      toast.show("Could not delete account", "error");
    }
  };

  return (
    <View style={s.root}>
      <ScreenHeader title="Settings" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.xl }}>
        {/* Account */}
        <View style={s.card}>
          <View style={s.accountRow}>
            <View style={[s.avatar, { backgroundColor: colors.brandPrimary }]}>
              <Text style={{ color: colors.onBrandPrimary, fontFamily: fonts.bold, fontSize: 20 }}>
                {(user?.name || user?.email || "S").charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.name}>{user?.name || "Sage user"}</Text>
              <Muted>{user?.email}</Muted>
            </View>
            <Badge label={user?.plan_key?.toUpperCase() ?? "FREE"} tone="brand" />
          </View>
        </View>

        {/* Profile */}
        <Section title="Profile">
          <View style={{ paddingVertical: spacing.md, gap: spacing.md }}>
            <Input testID="profile-name" label="Name" value={name} onChangeText={setName} placeholder="Your name" autoCapitalize="words" />
            <Input testID="profile-phone" label="Phone" value={phone} onChangeText={setPhone} placeholder="+91 98765 43210" keyboardType="numeric" />
            <Muted style={{ fontSize: 12 }}>Adding your phone lets Sage friends find and connect with you.</Muted>
            <Button testID="profile-save" title="Save profile" onPress={saveProfile} />
          </View>
        </Section>

        {/* Appearance */}
        <Section title="Appearance">
          <View style={s.segment}>
            {(["light", "dark", "system"] as ThemeMode[]).map((m) => (
              <Pressable key={m} testID={`theme-${m}`} onPress={() => changeTheme(m)} style={[s.segBtn, themeMode === m && { backgroundColor: colors.brandPrimary }]}>
                <Text style={[s.segText, { color: themeMode === m ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>{m[0].toUpperCase() + m.slice(1)}</Text>
              </Pressable>
            ))}
          </View>
        </Section>

        {/* Review */}
        <Section title="AI Review — auto approval">
          <Muted style={{ marginBottom: spacing.sm }}>Safe AI suggestions auto-approve after this delay. Ambiguous ones always wait for you.</Muted>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {REVIEW_OPTIONS.map((o) => {
              const active = (settings.review_duration_minutes ?? 120) === o.value;
              return (
                <Pressable key={o.value} testID={`review-${o.value}`} onPress={() => patch("review_duration_minutes", o.value)} style={[s.chip, active && { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }]}>
                  <Text style={[s.chipText, { color: active ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>{o.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </Section>

        {/* Projects */}
        <Section title="Projects">
          <ToggleRow icon="albums-outline" label="Auto-create projects" value={settings.auto_create_projects === "auto"} onValueChange={(v) => patch("auto_create_projects", v ? "auto" : "ask")} />
        </Section>

        {/* Sage AI */}
        <Section title="Sage AI">
          <ToggleRow icon="search-outline" label="AI Search" value={settings.ai_search !== false} onValueChange={(v) => patch("ai_search", v)} />
          <ToggleRow icon="color-wand-outline" label="AI personalization" value={settings.ai_personalization !== false} onValueChange={(v) => patch("ai_personalization", v)} />
        </Section>

        {/* Voice */}
        <Section title="Voice">
          <Muted style={{ marginBottom: spacing.sm }}>Transcription language</Muted>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: spacing.md }}>
            {LANGS.map((l) => {
              const active = (settings.voice_language ?? "auto") === l.value;
              return (
                <Pressable key={l.value} testID={`lang-${l.value}`} onPress={() => patch("voice_language", l.value)} style={[s.chip, active && { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }]}>
                  <Text style={[s.chipText, { color: active ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>{l.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <ToggleRow icon="mic-outline" label="Live transcript" value={settings.live_transcript !== false} onValueChange={(v) => patch("live_transcript", v)} />
          <ToggleRow icon="stop-circle-outline" label="Auto-stop when I pause" value={settings.auto_stop !== false} onValueChange={(v) => patch("auto_stop", v)} />
          <Muted style={{ marginTop: spacing.sm, marginBottom: 6 }}>Auto-stop sensitivity</Muted>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: spacing.md }}>
            {["fast", "normal", "relaxed"].map((v) => {
              const active = (settings.auto_stop_sensitivity ?? "normal") === v;
              return (
                <Pressable key={v} testID={`autostop-${v}`} onPress={() => patch("auto_stop_sensitivity", v)} style={[s.chip, active && { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }]}>
                  <Text style={[s.chipText, { color: active ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>{v[0].toUpperCase() + v.slice(1)}</Text>
                </Pressable>
              );
            })}
          </View>
          <ToggleRow icon="volume-high-outline" label="Voice feedback" value={settings.voice_feedback !== false} onValueChange={(v) => patch("voice_feedback", v)} />
          <ToggleRow icon="phone-portrait-outline" label="Vibration" value={settings.vibration !== false} onValueChange={(v) => patch("vibration", v)} />
        </Section>

        {/* Google */}
        <Section title="Google Integrations">
          <LinkRow icon="calendar-outline" label="Google Calendar" right={<Badge label="Setup required" tone="warning" />} />
          <LinkRow icon="checkbox-outline" label="Google Tasks" right={<Badge label="Setup required" tone="warning" />} />
          <LinkRow icon="people-outline" label="Google Contacts" right={<Badge label="Setup required" tone="warning" />} />
        </Section>

        {/* Library */}
        <Section title="Sage Library">
          <LinkRow icon="recording-outline" label="Meetings" onPress={() => router.push("/meetings")} testID="settings-meetings" />
          <LinkRow icon="document-text-outline" label="Documents" onPress={() => router.push("/documents")} testID="settings-documents" />
          <LinkRow icon="create-outline" label="Notes" onPress={() => router.push("/notes")} testID="settings-notes" />
          <LinkRow icon="people-circle-outline" label="Sage Friends" onPress={() => router.push("/friends")} testID="settings-friends" />
        </Section>

        {/* Subscription */}
        <Section title="Subscription">
          <LinkRow icon="diamond-outline" label="Manage plan" onPress={() => router.push("/subscription")} testID="settings-subscription" />
        </Section>

        {user?.role === "SUPER_ADMIN" ? (
          <Section title="Administration">
            <LinkRow icon="shield-outline" label="Super Admin" onPress={() => router.push("/admin")} testID="settings-admin" />
          </Section>
        ) : null}

        {/* Privacy */}
        <Section title="Privacy & Data">
          <LinkRow icon="download-outline" label="Export my data" onPress={doExport} testID="settings-export" />
          <LinkRow icon="shield-checkmark-outline" label="Privacy Policy" onPress={() => WebBrowser.openBrowserAsync(PRIVACY_URL)} testID="settings-privacy" />
          <LinkRow icon="trash-outline" label="Delete account" onPress={doDelete} tone="error" testID="settings-delete" />
        </Section>

        <Pressable testID="logout-button" onPress={() => { logout(); router.replace("/(auth)/login"); }} style={[s.logout, { borderColor: colors.border }]}>
          <Icon name="log-out-outline" size={18} color={colors.error} />
          <Text style={[s.logoutText, { color: colors.error }]}>Log out</Text>
        </Pressable>
        <Muted style={{ textAlign: "center" }}>Sage · v1.0.0</Muted>
      </ScrollView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const s = useStyles();
  return (
    <View>
      <Text style={s.sectionLabel}>{title}</Text>
      <View style={s.card}>{children}</View>
    </View>
  );
}

function ToggleRow({ icon, label, value, onValueChange }: { icon: IoniconName; label: string; value: boolean; onValueChange: (v: boolean) => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.row}>
      <Icon name={icon} size={20} color={colors.onSurfaceTertiary} />
      <Text style={s.rowLabel}>{label}</Text>
      <Switch value={value} onValueChange={onValueChange} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.surfaceSecondary} />
    </View>
  );
}

function LinkRow({ icon, label, onPress, right, tone, testID }: { icon: IoniconName; label: string; onPress?: () => void; right?: React.ReactNode; tone?: "error"; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} style={s.row}>
      <Icon name={icon} size={20} color={tone === "error" ? colors.error : colors.onSurfaceTertiary} />
      <Text style={[s.rowLabel, tone === "error" && { color: colors.error }]}>{label}</Text>
      {right ?? <Icon name="chevron-forward" size={18} color={colors.muted} />}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.lg },
  accountRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: spacing.lg },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  name: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 16 },
  sectionLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 12, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: spacing.sm, marginLeft: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, borderBottomWidth: 0 },
  rowLabel: { flex: 1, color: colors.onSurface, fontFamily: fonts.medium, fontSize: 15 },
  segment: { flexDirection: "row", backgroundColor: colors.surfaceTertiary, borderRadius: radius.md, padding: 4, gap: 4, marginVertical: spacing.md },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: radius.sm, alignItems: "center" },
  segText: { fontFamily: fonts.semibold, fontSize: 13 },
  chip: { paddingHorizontal: 16, height: 36, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary, borderWidth: 1, borderColor: colors.border },
  chipText: { fontFamily: fonts.semibold, fontSize: 13 },
  logout: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 15, borderRadius: radius.md, borderWidth: 1, marginTop: spacing.sm },
  logoutText: { fontFamily: fonts.semibold, fontSize: 15 },
}));
