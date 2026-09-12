import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/src/api";
import { RevisionHistory } from "@/src/components/revision-history";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Body, Card, Input, Muted } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { HeaderIconButton, ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

const AI_ACTIONS: { mode: string; label: string; icon: IoniconName }[] = [
  { mode: "summary", label: "Summarize", icon: "sparkles" },
  { mode: "rewrite", label: "Rewrite", icon: "color-wand" },
  { mode: "extract", label: "Extract tasks", icon: "git-branch" },
];

export default function NoteEditor() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, refetch } = useQuery<any>({ queryKey: ["note", id], queryFn: () => api.get(`/notes`).then((all: any[]) => all.find((n) => n.id === id)) });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (data && !loaded) {
      setTitle(data.title ?? "");
      setBody(data.body ?? "");
      setLoaded(true);
    }
  }, [data, loaded]);

  const save = async () => {
    try {
      await api.patch(`/notes/${id}`, { title, body });
      qc.invalidateQueries({ queryKey: ["notes"] });
      qc.invalidateQueries({ queryKey: ["note", id] });
      qc.invalidateQueries({ queryKey: ["revisions", "notes", id] });
      toast.show("Saved", "success");
    } catch {
      toast.show("Save failed", "error");
    }
  };

  const runAI = async (mode: string) => {
    setBusy(mode);
    try {
      await api.patch(`/notes/${id}`, { title, body }); // persist first
      const res = await api.post<any>("/ai/note-actions", { note_id: id, mode });
      if (mode === "rewrite" && res.text) {
        setBody(res.text);
        toast.show("Rewritten", "success");
      } else if (mode === "summary") {
        refetch();
        toast.show("Summary ready", "success");
      } else if (mode === "extract") {
        const count = (res.reviews ?? []).length;
        toast.show(count ? `${count} item(s) sent to review` : "No actions found", count ? "success" : "info");
        if (count) router.push("/(tabs)/inbox");
      }
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "AI action failed", "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={s.root}>
      <ScreenHeader title="Note" onBack={() => router.back()} right={<HeaderIconButton icon="checkmark" testID="note-save" onPress={save} />} />
      <KeyboardAwareScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xxl, gap: spacing.md }} bottomOffset={20} keyboardShouldPersistTaps="handled">
        <Input testID="note-title" value={title} onChangeText={setTitle} placeholder="Title" autoCapitalize="sentences" />
        <Input testID="note-body" value={body} onChangeText={setBody} placeholder="Start writing…" multiline style={{ minHeight: 200 }} />

        {data?.ai_summary ? (
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <Icon name="sparkles" size={15} color={colors.brandPrimary} />
              <Text style={s.sumTitle}>AI summary</Text>
            </View>
            <Body style={{ fontSize: 14 }}>{data.ai_summary}</Body>
          </Card>
        ) : null}

        <Muted>Sage AI</Muted>
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          {AI_ACTIONS.map((a) => (
            <Pressable key={a.mode} testID={`note-ai-${a.mode}`} onPress={() => runAI(a.mode)} disabled={!!busy} style={s.aiBtn}>
              <Icon name={a.icon} size={16} color={colors.brandPrimary} />
              <Text style={s.aiText}>{busy === a.mode ? "…" : a.label}</Text>
            </Pressable>
          ))}
        </View>

        <RevisionHistory coll="notes" itemId={String(id)} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  sumTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 14 },
  aiBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 12, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border },
  aiText: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 12.5 },
}));
