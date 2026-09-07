import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/src/api";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Button, Card, Chip, Input, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { useToast } from "@/src/ui/toast";

type Channel = "whatsapp" | "sms" | "email";
const CHANNELS: { key: Channel; label: string; icon: IoniconName }[] = [
  { key: "whatsapp", label: "WhatsApp", icon: "logo-whatsapp" },
  { key: "sms", label: "SMS", icon: "chatbubble" },
  { key: "email", label: "Email", icon: "mail" },
];

export default function Compose() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ channel?: string; recipient?: string; body?: string; subject?: string }>();

  const [channel, setChannel] = useState<Channel>((params.channel as Channel) || "whatsapp");
  const [recipient, setRecipient] = useState(params.recipient ?? "");
  const [intent, setIntent] = useState("");
  const [subject, setSubject] = useState(params.subject ?? "");
  const [body, setBody] = useState(params.body ?? "");
  const [drafting, setDrafting] = useState(false);

  const draft = async () => {
    if (!intent.trim()) return toast.show("Tell Sage what to say", "error");
    setDrafting(true);
    try {
      const res = await api.post<{ subject: string; body: string }>("/ai/compose", {
        kind: channel,
        recipient: recipient.trim(),
        intent: intent.trim(),
      });
      setSubject(res.subject || "");
      setBody(res.body || "");
      toast.show("Draft ready — review before sending", "success");
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Could not draft message", "error");
    } finally {
      setDrafting(false);
    }
  };

  const openComposer = async () => {
    if (!body.trim()) return toast.show("Draft a message first", "error");
    const text = encodeURIComponent(body);
    let url = "";
    if (channel === "whatsapp") {
      const digits = recipient.replace(/[^\d]/g, "");
      url = digits ? `https://wa.me/${digits}?text=${text}` : `whatsapp://send?text=${text}`;
    } else if (channel === "sms") {
      const sep = Platform.OS === "ios" ? "&" : "?";
      url = `sms:${recipient.trim()}${sep}body=${text}`;
    } else {
      url = `mailto:${recipient.trim()}?subject=${encodeURIComponent(subject)}&body=${text}`;
    }
    try {
      await Linking.openURL(url);
    } catch {
      toast.show("No app found to open this message", "error");
    }
  };

  const recipientLabel = channel === "email" ? "Recipient email" : "Recipient phone (with country code)";

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <Text style={s.title}>Send a Message</Text>
        <Pressable testID="compose-close" onPress={() => router.back()} hitSlop={10} style={s.close}>
          <Icon name="close" size={22} color={colors.onSurface} />
        </Pressable>
      </View>

      <KeyboardAwareScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xxl, gap: spacing.lg }} bottomOffset={20} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          {CHANNELS.map((c) => (
            <Pressable key={c.key} testID={`channel-${c.key}`} onPress={() => setChannel(c.key)} style={[s.channel, { borderColor: channel === c.key ? colors.brandPrimary : colors.border, backgroundColor: channel === c.key ? colors.brandTertiary : colors.surfaceSecondary }]}>
              <Icon name={c.icon} size={20} color={channel === c.key ? colors.onBrandTertiary : colors.muted} />
              <Text style={[s.channelText, { color: channel === c.key ? colors.onBrandTertiary : colors.onSurfaceTertiary }]}>{c.label}</Text>
            </Pressable>
          ))}
        </View>

        <Input testID="compose-recipient" label={recipientLabel} value={recipient} onChangeText={setRecipient} placeholder={channel === "email" ? "name@example.com" : "e.g. 15551234567"} keyboardType={channel === "email" ? "email-address" : "numeric"} autoCapitalize="none" />

        <Input testID="compose-intent" label="What should Sage say?" value={intent} onChangeText={setIntent} placeholder="e.g. Tell Pranali I'll reach by four" multiline />

        <Button testID="compose-draft" title="Draft with Sage" icon="sparkles" onPress={draft} loading={drafting} variant="secondary" />

        {body ? (
          <Card testID="compose-draft-card">
            <Text style={s.draftLabel}>Draft (edit before sending)</Text>
            {channel === "email" ? (
              <Input testID="compose-subject" label="Subject" value={subject} onChangeText={setSubject} placeholder="Subject" style={{ marginTop: spacing.sm }} />
            ) : null}
            <Input testID="compose-body" value={body} onChangeText={setBody} placeholder="Message" multiline style={{ marginTop: spacing.sm, minHeight: 120 }} />
            <Muted style={{ marginTop: spacing.sm }}>Sage opens your {channel === "whatsapp" ? "WhatsApp" : channel === "sms" ? "SMS" : "email"} app with this prefilled. You tap Send.</Muted>
          </Card>
        ) : null}

        <Button testID="compose-open" title={`Open in ${channel === "whatsapp" ? "WhatsApp" : channel === "sms" ? "Messages" : "Email"}`} icon="send" onPress={openComposer} disabled={!body} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 22 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  channel: { flex: 1, alignItems: "center", gap: 6, paddingVertical: spacing.md, borderRadius: radius.md, borderWidth: 1.5 },
  channelText: { fontFamily: fonts.semibold, fontSize: 12.5 },
  draftLabel: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 14 },
}));
