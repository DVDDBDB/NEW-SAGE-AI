import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { DateTimeField } from "@/src/ui/datetime";
import { Badge, Button, Chip, Input } from "@/src/ui/kit";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

const KINDS = ["task", "event", "reminder", "note"];
const PRIORITIES = ["low", "medium", "high", "urgent"];

export default function ReviewEdit() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, isLoading } = useQuery<any>({ queryKey: ["review", id], queryFn: () => api.get(`/reviews/${id}`) });
  const { data: projects } = useQuery<any[]>({ queryKey: ["projects"], queryFn: () => api.get("/projects") });

  const [f, setF] = useState<any>(null);
  useEffect(() => {
    if (data && !f) {
      const p = data.payload || {};
      setF({
        kind: data.kind,
        title: data.title ?? p.title ?? "",
        description: p.description ?? "",
        priority: p.priority ?? "medium",
        location: p.location ?? "",
        people: (p.people || []).join(", "),
        due_at: p.due_at ?? null,
        start_at: p.start_at ?? null,
        end_at: p.end_at ?? null,
        remind_at: p.remind_at ?? null,
        project_id: data.project_id ?? null,
      });
    }
  }, [data, f]);

  const set = (k: string, v: any) => setF((c: any) => ({ ...c, [k]: v }));

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["reviews"] });
    qc.invalidateQueries({ queryKey: ["home"] });
    qc.invalidateQueries();
  };

  const approve = useMutation({
    mutationFn: () => api.post(`/reviews/${id}/approve`, {
      kind: f.kind,
      title: f.title,
      description: f.description,
      priority: f.priority,
      location: f.location,
      people: f.people ? f.people.split(",").map((x: string) => x.trim()).filter(Boolean) : [],
      due_at: f.due_at,
      start_at: f.start_at,
      end_at: f.end_at,
      remind_at: f.remind_at,
      project_id: f.project_id,
    }),
    onSuccess: () => { invalidate(); toast.show("Approved", "success"); router.back(); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  const reject = useMutation({
    mutationFn: () => api.post(`/reviews/${id}/reject`),
    onSuccess: () => { invalidate(); toast.show("Rejected", "info"); router.back(); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  if (isLoading || !f) {
    return (
      <View style={s.root}>
        <ScreenHeader title="Review" onBack={() => router.back()} />
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 40 }} />
      </View>
    );
  }

  const isTask = f.kind === "task";
  const isEvent = f.kind === "event";
  const isReminder = f.kind === "reminder";

  return (
    <View style={s.root}>
      <ScreenHeader
        title="Edit & approve"
        onBack={() => router.back()}
        right={data?.status === "NEEDS_ATTENTION" ? <Badge label="Needs attention" tone="error" /> : undefined}
      />
      <KeyboardAwareScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120, gap: spacing.lg }}
        bottomOffset={20}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ gap: 6 }}>
          <Text style={s.label}>Type</Text>
          <View style={s.wrap}>
            {KINDS.map((k) => <Chip key={k} label={k} active={f.kind === k} onPress={() => set("kind", k)} testID={`review-kind-${k}`} />)}
          </View>
        </View>

        <Input testID="review-title" label="Title" value={f.title} onChangeText={(v) => set("title", v)} autoCapitalize="sentences" />
        <Input testID="review-description" label="Description" value={f.description} onChangeText={(v) => set("description", v)} placeholder="Optional" multiline />

        {isTask ? (
          <View style={{ gap: 6 }}>
            <Text style={s.label}>Priority</Text>
            <View style={s.wrap}>
              {PRIORITIES.map((p) => <Chip key={p} label={p} active={f.priority === p} onPress={() => set("priority", p)} testID={`review-priority-${p}`} />)}
            </View>
          </View>
        ) : null}

        {isTask ? <DateTimeField testID="review-due" label="Due date" value={f.due_at} onChange={(v) => set("due_at", v)} /> : null}
        {isEvent ? <DateTimeField testID="review-start" label="Starts" value={f.start_at} onChange={(v) => set("start_at", v)} /> : null}
        {isEvent ? <DateTimeField testID="review-end" label="Ends" value={f.end_at} onChange={(v) => set("end_at", v)} /> : null}
        {isReminder ? <DateTimeField testID="review-remind" label="Remind me" value={f.remind_at} onChange={(v) => set("remind_at", v)} /> : null}
        {isTask || isEvent ? <DateTimeField testID="review-reminder" label="Reminder (before)" value={f.remind_at} onChange={(v) => set("remind_at", v)} /> : null}

        {isEvent ? <Input testID="review-location" label="Location" value={f.location} onChangeText={(v) => set("location", v)} placeholder="Optional" /> : null}

        {f.kind !== "note" ? (
          <Input testID="review-people" label="Contact / people" value={f.people} onChangeText={(v) => set("people", v)} placeholder="Comma separated" autoCapitalize="words" />
        ) : null}

        {projects && projects.length ? (
          <View style={{ gap: 6 }}>
            <Text style={s.label}>Project</Text>
            <View style={s.wrap}>
              <Chip label="None" active={!f.project_id} onPress={() => set("project_id", null)} />
              {projects.map((p) => <Chip key={p.id} label={p.name} active={f.project_id === p.id} onPress={() => set("project_id", p.id)} />)}
            </View>
          </View>
        ) : null}
      </KeyboardAwareScrollView>

      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button testID="review-reject" title="Reject" variant="secondary" onPress={() => reject.mutate()} loading={reject.isPending} style={{ flex: 1 }} />
        <Button testID="review-approve" title="Approve" icon="checkmark" onPress={() => approve.mutate()} loading={approve.isPending} style={{ flex: 1.5 }} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  label: { color: colors.onSurfaceTertiary, fontFamily: fonts.medium, fontSize: 12.5 },
  wrap: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  footer: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
}));
