import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/src/api";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Body, Button, Card, Input, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { useToast } from "@/src/ui/toast";

const SUGGESTIONS = [
  "What is planned today?",
  "Show everything overdue",
  "Which bills are due?",
  "Summarise everything pending this week",
];

export default function Search() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [citations, setCitations] = useState<any[]>([]);

  useEffect(() => {
    if (params.q) run(params.q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.q]);

  const run = async (q?: string) => {
    const question = (q ?? query).trim();
    if (!question) return;
    setQuery(question);
    setLoading(true);
    setAnswer(null);
    try {
      const res = await api.post<{ answer: string; citations: any[] }>("/ai/search", { query: question });
      setAnswer(res.answer);
      setCitations(res.citations ?? []);
    } catch (e) {
      setAnswer(e instanceof ApiError ? e.message : "Search failed");
      setCitations([]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <Text style={s.title}>Ask Sage</Text>
        <Pressable testID="search-close" onPress={() => router.back()} hitSlop={10} style={s.close}>
          <Icon name="close" size={22} color={colors.onSurface} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }} keyboardShouldPersistTaps="handled">
        <Muted>Ask anything about your tasks, events, notes, meetings and documents. Sage searches only your data.</Muted>
        {!answer && !loading ? (
          <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
            {SUGGESTIONS.map((q) => (
              <Pressable key={q} testID={`suggest-${q.slice(0, 6)}`} onPress={() => run(q)} style={s.sug}>
                <Icon name="search-outline" size={16} color={colors.brandPrimary} />
                <Text style={s.sugText}>{q}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {loading ? (
          <Card><Muted>Sage is thinking…</Muted></Card>
        ) : answer ? (
          <Card testID="search-answer">
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Icon name="sparkles" size={18} color={colors.brandPrimary} />
              <Body style={{ flex: 1 }}>{answer}</Body>
            </View>
            {citations.length > 0 ? (
              <View style={{ marginTop: spacing.md, gap: 6 }}>
                <Muted style={{ fontSize: 12 }}>Based on:</Muted>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {citations.map((c, i) => (
                    <View key={i} style={s.cit}>
                      <Icon name="document-text-outline" size={12} color={colors.onBrandTertiary} />
                      <Text style={s.citText} numberOfLines={1}>{c.title || c.type}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </Card>
        ) : null}
      </ScrollView>

      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          <View style={{ flexDirection: "row", gap: spacing.sm, alignItems: "flex-end" }}>
            <View style={{ flex: 1 }}>
              <Input testID="search-input" value={query} onChangeText={setQuery} placeholder="Ask Sage…" onSubmitEditing={() => run()} returnKeyType="send" />
            </View>
            <Button testID="search-submit" title="" icon="arrow-up" onPress={() => run()} loading={loading} style={{ width: 56, paddingHorizontal: 0 }} />
          </View>
        </View>
      </KeyboardStickyView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 22 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  sug: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surfaceSecondary, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: spacing.md },
  sugText: { flex: 1, color: colors.onSurface, fontFamily: fonts.medium, fontSize: 14 },
  cit: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: colors.brandTertiary, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5, maxWidth: 180 },
  citText: { color: colors.onBrandTertiary, fontFamily: fonts.medium, fontSize: 11 },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
}));
