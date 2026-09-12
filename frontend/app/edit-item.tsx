import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { RevisionHistory } from "@/src/components/revision-history";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { DateTimeField } from "@/src/ui/datetime";
import { Badge, Button, Chip, Input } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

type ItemType = "task" | "event" | "reminder";
const PRIORITIES = ["low", "medium", "high", "urgent"];
const PATHS: Record<ItemType, string> = { task: "/tasks", event: "/events", reminder: "/reminders" };
const COLLS: Record<ItemType, string> = { task: "tasks", event: "events", reminder: "reminders" };
const TITLES: Record<ItemType, string> = { task: "Edit task", event: "Edit event", reminder: "Edit reminder" };

export default function EditItem() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ type?: string; id?: string }>();
  const type = (params.type as ItemType) || "task";
  const id = String(params.id);
  const base = PATHS[type];

  const { data, isLoading } = useQuery<any>({
    queryKey: [COLLS[type], "one", id],
    queryFn: () => api.get(base).then((all: any[]) => all.find((x) => x.id === id)),
  });
  const { data: projects } = useQuery<any[]>({ queryKey: ["projects"], queryFn: () => api.get("/projects") });

  const [f, setF] = useState<any>(null);
  useEffect(() => {
    if (data && !f) {
      setF({
        title: data.title ?? "",
        description: data.description ?? "",
        priority: data.priority ?? "medium",
        location: data.location ?? "",
        people: (data.people || data.participants || []).join(", "),
        due_at: data.due_at ?? null,
        start_at: data.start_at ?? null,
        end_at: data.end_at ?? null,
        remind_at: data.remind_at ?? null,
        reminder_at: data.reminder_at ?? null,
        project_id: data.project_id ?? null,
        status: data.status ?? "open",
        done: !!data.done,
      });
    }
  }, [data, f]);

  const set = (k: string, v: any) => setF((c: any) => ({ ...c, [k]: v }));

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: [COLLS[type]] });
    qc.invalidateQueries({ queryKey: ["revisions", COLLS[type], id] });
    qc.invalidateQueries({ queryKey: ["home"] });
    qc.invalidateQueries();
  };

  const buildBody = () => {
    const people = f.people ? f.people.split(",").map((x: string) => x.trim()).filter(Boolean) : [];
    if (type === "task") return { title: f.title, description: f.description, priority: f.priority, due_at: f.due_at, reminder_at: f.reminder_at, project_id: f.project_id, people, status: f.status };
    if (type === "event") return { title: f.title, description: f.description, location: f.location, start_at: f.start_at, end_at: f.end_at, reminder_at: f.reminder_at, project_id: f.project_id, participants: people };
    return { title: f.title, remind_at: f.remind_at, project_id: f.project_id, done: f.done };
  };

  const save = useMutation({
    mutationFn: () => api.patch(`${base}/${id}`, buildBody()),
    onSuccess: () => { invalidate(); toast.show("Saved", "success"); router.back(); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  const remove = useMutation({
    mutationFn: () => api.del(`${base}/${id}`),
    onSuccess: () => { invalidate(); toast.show("Deleted", "info"); router.back(); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  if (isLoading || !f) {
    return (
      <View style={s.root}>
        <ScreenHeader title={TITLES[type]} onBack={() => router.back()} />
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 40 }} />
      </View>
    );
  }

  const isTask = type === "task";
  const isEvent = type === "event";
  const isReminder = type === "reminder";
  const completed = f.status === "completed";

  return (
    <View style={s.root}>
      <ScreenHeader
        title={TITLES[type]}
        onBack={() => router.back()}
        right={
          <Pressable testID="edit-delete" onPress={() => remove.mutate()} hitSlop={10} style={s.iconBtn}>
            <Icon name="trash-outline" size={20} color={colors.error} />
          </Pressable>
        }
      />
      <KeyboardAwareScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120, gap: spacing.lg }}
        bottomOffset={20}
        keyboardShouldPersistTaps="handled"
      >
        {completed ? <Badge label="Completed" tone="success" /> : null}
        <Input testID="edit-title" label="Title" value={f.title} onChangeText={(v) => set("title", v)} autoCapitalize="sentences" />
        {!isReminder ? (
          <Input testID="edit-description" label="Description" value={f.description} onChangeText={(v) => set("description", v)} placeholder="Optional" multiline />
        ) : null}

        {isTask ? (
          <View style={{ gap: 6 }}>
            <Text style={s.label}>Priority</Text>
            <View style={s.wrap}>
              {PRIORITIES.map((p) => <Chip key={p} label={p} active={f.priority === p} onPress={() => set("priority", p)} testID={`edit-priority-${p}`} />)}
            </View>
          </View>
        ) : null}

        {isTask ? <DateTimeField testID="edit-due" label="Due date" value={f.due_at} onChange={(v) => set("due_at", v)} /> : null}
        {isEvent ? <DateTimeField testID="edit-start" label="Starts" value={f.start_at} onChange={(v) => set("start_at", v)} /> : null}
        {isEvent ? <DateTimeField testID="edit-end" label="Ends" value={f.end_at} onChange={(v) => set("end_at", v)} /> : null}
        {isReminder ? <DateTimeField testID="edit-remind" label="Remind me" value={f.remind_at} onChange={(v) => set("remind_at", v)} /> : null}
        {isTask || isEvent ? <DateTimeField testID="edit-reminder" label="Reminder (before)" value={f.reminder_at} onChange={(v) => set("reminder_at", v)} /> : null}

        {isEvent ? <Input testID="edit-location" label="Location" value={f.location} onChangeText={(v) => set("location", v)} placeholder="Optional" /> : null}
        {isTask || isEvent ? (
          <Input testID="edit-people" label={isEvent ? "Participants" : "People"} value={f.people} onChangeText={(v) => set("people", v)} placeholder="Comma separated" autoCapitalize="words" />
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

        {isTask ? (
          <Button
            testID="edit-toggle-complete"
            title={completed ? "Reopen task" : "Mark complete"}
            icon={completed ? "refresh" : "checkmark-done"}
            variant="secondary"
            onPress={() => set("status", completed ? "open" : "completed")}
          />
        ) : null}

        <RevisionHistory coll={COLLS[type]} itemId={id} />
      </KeyboardAwareScrollView>

      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button testID="edit-save" title="Save changes" icon="checkmark" onPress={() => save.mutate()} loading={save.isPending} full />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  label: { color: colors.onSurfaceTertiary, fontFamily: fonts.medium, fontSize: 12.5 },
  wrap: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
}));
