import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/src/api";
import { useAuth } from "@/src/auth";
import { calendarLabel } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Body, Card, EmptyState, Muted, SectionTitle } from "@/src/ui/kit";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { HeaderIconButton } from "@/src/ui/screen";
import { SageMark } from "@/src/ui/logo";
import { VoiceOrb } from "@/src/ui/orb";
import { useToast } from "@/src/ui/toast";

type HomeData = {
  greeting_name: string;
  next_event: any | null;
  important_tasks: any[];
  pending_reviews: number;
  overdue: number;
  suggestions: any[];
};

const QUICK: { label: string; icon: IoniconName; href: string }[] = [
  { label: "Record Meeting", icon: "recording", href: "/meeting-record" },
  { label: "Scan Document", icon: "scan", href: "/document-scan" },
  { label: "Add Task", icon: "checkbox", href: "/add-item?type=task" },
  { label: "Add Event", icon: "calendar", href: "/add-item?type=event" },
  { label: "Send Message", icon: "send", href: "/compose" },
];

const LIBRARY: { label: string; icon: IoniconName; href: string }[] = [
  { label: "Tasks", icon: "checkbox-outline", href: "/library/tasks" },
  { label: "Events", icon: "calendar-outline", href: "/library/events" },
  { label: "Reminders", icon: "alarm-outline", href: "/library/reminders" },
  { label: "Notes", icon: "create-outline", href: "/notes" },
  { label: "Meetings", icon: "recording-outline", href: "/meetings" },
  { label: "Documents", icon: "document-text-outline", href: "/documents" },
  { label: "Projects", icon: "albums-outline", href: "/(tabs)/projects" },
  { label: "Contacts", icon: "people-outline", href: "/contacts" },
  { label: "Friends", icon: "person-circle-outline", href: "/friends" },
  { label: "Shared", icon: "paper-plane-outline", href: "/shares" },
];

export default function Home() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { user } = useAuth();

  const { data, refetch, isRefetching } = useQuery<HomeData>({
    queryKey: ["home"],
    queryFn: () => api.get("/home"),
  });
  const { data: notif } = useQuery<any[]>({ queryKey: ["notifications"], queryFn: () => api.get("/notifications") });
  const unread = (notif ?? []).filter((n) => !n.read).length;

  const [briefing, setBriefing] = useState<string | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingErr, setBriefingErr] = useState<string | null>(null);

  const loadBriefing = async () => {
    setBriefingLoading(true);
    setBriefingErr(null);
    try {
      const res = await api.get<{ briefing: string }>("/ai/briefing");
      setBriefing(res.briefing);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "Could not load briefing";
      setBriefingErr(msg);
    } finally {
      setBriefingLoading(false);
    }
  };

  const greeting = data?.greeting_name || user?.name || "there";

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
          <SageMark size={38} stroke={colors.onBrandPrimary} background={colors.brandPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={s.hi}>Hello, {greeting}</Text>
            <Text style={s.sub}>What can Sage do for you?</Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <HeaderIconButton icon="search" testID="home-search" onPress={() => router.push("/search")} />
          <HeaderIconButton icon="notifications" testID="home-notifications" badge={unread} onPress={() => router.push("/(tabs)/inbox")} />
          <HeaderIconButton icon="person" testID="home-profile" onPress={() => router.push("/settings")} />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: spacing.xxxl, paddingHorizontal: spacing.lg }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        <View style={s.hero}>
          <VoiceOrb testID="home-voice-orb" size={190} onPress={() => router.push("/record")} />
          <Text style={s.askTitle}>Tap to speak</Text>
          <Muted style={{ textAlign: "center" }}>Sage listens, understands and acts — one tap, then just talk</Muted>
        </View>

        {/* Daily Briefing */}
        <Card testID="briefing-card" style={{ marginTop: spacing.sm }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <Icon name="sunny" size={18} color={colors.brandPrimary} />
            <Text style={s.cardTitle}>Daily briefing</Text>
          </View>
          {briefing ? (
            <Body style={{ fontSize: 14 }}>{briefing}</Body>
          ) : briefingErr ? (
            <Muted>{briefingErr}</Muted>
          ) : (
            <Muted>Get an AI summary of your day — events, priorities and follow-ups.</Muted>
          )}
          <Pressable testID="briefing-generate" onPress={loadBriefing} disabled={briefingLoading} style={s.briefBtn}>
            <Text style={[s.briefBtnText, { color: colors.brandPrimary }]}>{briefingLoading ? "Thinking…" : briefing ? "Refresh briefing" : "Generate briefing"}</Text>
            <Icon name="arrow-forward" size={15} color={colors.brandPrimary} />
          </Pressable>
          <Pressable testID="briefing-view-day" onPress={() => router.push("/briefing")} style={[s.briefBtn, { marginTop: spacing.sm }]}>
            <Text style={[s.briefBtnText, { color: colors.brandPrimary }]}>View today&apos;s full plan</Text>
            <Icon name="chevron-forward" size={15} color={colors.brandPrimary} />
          </Pressable>
        </Card>

        {/* Quick actions */}
        <View style={s.quickGrid}>
          {QUICK.map((q) => (
            <Pressable key={q.label} testID={`quick-${q.label.replace(/\s+/g, "-").toLowerCase()}`} onPress={() => router.push(q.href as any)} style={s.quick}>
              <View style={s.quickIcon}>
                <Icon name={q.icon} size={20} color={colors.brandPrimary} />
              </View>
              <Text style={s.quickLabel}>{q.label}</Text>
            </Pressable>
          ))}
        </View>

        {/* Library */}
        <View style={{ marginTop: spacing.xl }}>
          <SectionTitle title="Library" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, paddingRight: spacing.lg }}>
            {LIBRARY.map((l) => (
              <Pressable key={l.label} testID={`library-${l.label.toLowerCase()}`} onPress={() => router.push(l.href as any)} style={s.libTile}>
                <Icon name={l.icon} size={22} color={colors.brandPrimary} />
                <Text style={s.libLabel}>{l.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {data && data.pending_reviews > 0 ? (
          <Pressable testID="home-reviews-banner" onPress={() => router.push("/(tabs)/inbox")} style={[s.banner, { backgroundColor: colors.brandTertiary }]}>
            <Icon name="shield-checkmark" size={20} color={colors.onBrandTertiary} />
            <View style={{ flex: 1 }}>
              <Text style={[s.bannerTitle, { color: colors.onBrandTertiary }]}>{data.pending_reviews} item(s) pending review</Text>
              <Text style={[s.bannerSub, { color: colors.onBrandTertiary }]}>Sage will auto-approve safe items. Tap to review.</Text>
            </View>
            <Icon name="chevron-forward" size={18} color={colors.onBrandTertiary} />
          </Pressable>
        ) : null}

        {/* Next event */}
        <View style={{ marginTop: spacing.xl }}>
          <SectionTitle title="Next event" actionLabel="Calendar" onAction={() => router.push("/(tabs)/calendar")} />
          {data?.next_event ? (
            <Card testID="home-next-event" onPress={() => router.push(`/event/${data.next_event.id}`)}>
              <Text style={s.eventTitle}>{data.next_event.title}</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
                <Icon name="time-outline" size={14} color={colors.muted} />
                <Muted>{calendarLabel(data.next_event.start_at)}</Muted>
              </View>
              {data.next_event.location ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
                  <Icon name="location-outline" size={14} color={colors.muted} />
                  <Muted>{data.next_event.location}</Muted>
                </View>
              ) : null}
            </Card>
          ) : (
            <Card><Muted>No upcoming events.</Muted></Card>
          )}
        </View>

        {/* Important tasks */}
        <View style={{ marginTop: spacing.xl }}>
          <SectionTitle title="Important tasks" actionLabel={data?.overdue ? `${data.overdue} overdue` : undefined} />
          {data && data.important_tasks.length > 0 ? (
            <View style={{ gap: spacing.sm }}>
              {data.important_tasks.map((t) => (
                <Card key={t.id} testID={`home-task-${t.id}`} onPress={() => router.push(`/task/${t.id}`)}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View style={[s.dot, { backgroundColor: priorityColor(t.priority, colors) }]} />
                    <Text style={s.taskTitle} numberOfLines={1}>{t.title}</Text>
                    {t.overdue ? <Badge label="Overdue" tone="error" /> : null}
                    <Badge label={t.priority} tone={t.priority === "urgent" || t.priority === "high" ? "warning" : "neutral"} />
                  </View>
                </Card>
              ))}
            </View>
          ) : (
            <Card><Muted>Nothing urgent. You&apos;re on top of things.</Muted></Card>
          )}
        </View>

        {/* Suggestions */}
        {data && data.suggestions.length > 0 ? (
          <View style={{ marginTop: spacing.xl }}>
            <SectionTitle title="Smart suggestions" />
            {data.suggestions.map((sug) => (
              <Card key={sug.id} style={{ marginBottom: spacing.sm }}>
                <Text style={s.cardTitle}>{sug.title}</Text>
                {sug.body ? <Muted style={{ marginTop: 4 }}>{sug.body}</Muted> : null}
              </Card>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function priorityColor(p: string, colors: any) {
  if (p === "urgent") return colors.error;
  if (p === "high") return colors.warning;
  if (p === "medium") return colors.info;
  return colors.muted;
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  hi: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 18 },
  sub: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12.5 },
  hero: { alignItems: "center", paddingVertical: spacing.lg, gap: 4 },
  askTitle: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 24, marginTop: spacing.sm },
  cardTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  briefBtn: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.md },
  briefBtnText: { fontFamily: fonts.semibold, fontSize: 13 },
  quickGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md, marginTop: spacing.lg },
  quick: {
    width: "47%", flexGrow: 1, backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg,
    padding: spacing.lg, borderWidth: 1, borderColor: colors.border, gap: 10,
  },
  quickIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.brandTertiary, alignItems: "center", justifyContent: "center" },
  quickLabel: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 14 },
  libTile: { width: 92, height: 88, borderRadius: radius.lg, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", gap: 8 },
  libLabel: { color: colors.onSurface, fontFamily: fonts.medium, fontSize: 12.5 },
  banner: { flexDirection: "row", alignItems: "center", gap: 12, padding: spacing.lg, borderRadius: radius.lg, marginTop: spacing.xl },
  bannerTitle: { fontFamily: fonts.semibold, fontSize: 14 },
  bannerSub: { fontFamily: fonts.regular, fontSize: 12, marginTop: 2, opacity: 0.9 },
  eventTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 16 },
  taskTitle: { flex: 1, color: colors.onSurface, fontFamily: fonts.medium, fontSize: 15 },
  dot: { width: 10, height: 10, borderRadius: 5 },
}));
