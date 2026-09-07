import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { quickWhen } from "@/src/format";
import { fonts, makeStyles, spacing, useTheme } from "@/src/theme";
import { Button, Chip, Input } from "@/src/ui/kit";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

type ItemType = "task" | "event" | "reminder" | "note" | "project";

const TITLES: Record<ItemType, string> = {
  task: "New Task", event: "New Event", reminder: "New Reminder", note: "New Note", project: "New Project",
};

const WHENS: { key: Parameters<typeof quickWhen>[0]; label: string }[] = [
  { key: "in_2_hours", label: "In 2h" },
  { key: "today_evening", label: "Today 6pm" },
  { key: "tomorrow_morning", label: "Tmrw 9am" },
  { key: "tomorrow_evening", label: "Tmrw 6pm" },
  { key: "next_week", label: "Next week" },
];

const PRIORITIES = ["low", "medium", "high", "urgent"];

export default function AddItem() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ type?: string; projectId?: string }>();
  const type = (params.type as ItemType) || "task";

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [priority, setPriority] = useState("medium");
  const [whenKey, setWhenKey] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(params.projectId ?? null);

  const { data: projects } = useQuery<any[]>({
    queryKey: ["projects"],
    queryFn: () => api.get("/projects"),
    enabled: type !== "project",
  });

  const save = useMutation({
    mutationFn: async () => {
      const when = whenKey ? quickWhen(whenKey as any) : null;
      if (type === "project") return api.post("/projects", { name: title, description });
      if (type === "note") return api.post("/notes", { title, body: description, project_id: projectId });
      if (type === "task") return api.post("/tasks", { title, description, priority, due_at: when, project_id: projectId });
      if (type === "event") return api.post("/events", { title, description, location, start_at: when ?? quickWhen("in_2_hours"), project_id: projectId });
      return api.post("/reminders", { title, remind_at: when, project_id: projectId });
    },
    onSuccess: () => {
      qc.invalidateQueries();
      toast.show(`${TITLES[type].replace("New ", "")} created`, "success");
      router.back();
    },
    onError: (e: any) => toast.show(e?.message ?? "Failed to save", "error"),
  });

  const canSave = title.trim().length > 0;

  return (
    <View style={s.root}>
      <ScreenHeader title={TITLES[type]} onBack={() => router.back()} />
      <KeyboardAwareScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xxl, gap: spacing.lg }}
        bottomOffset={20}
        keyboardShouldPersistTaps="handled"
      >
        <Input
          testID="item-title-input"
          label={type === "project" ? "Project name" : "Title"}
          value={title}
          onChangeText={setTitle}
          placeholder={type === "project" ? "e.g. Grow Hospital" : "What would you like to add?"}
          autoCapitalize="sentences"
        />

        {type === "event" ? (
          <Input testID="item-location-input" label="Location" value={location} onChangeText={setLocation} placeholder="Optional" />
        ) : null}

        {type === "note" || type === "project" || type === "task" ? (
          <Input
            testID="item-desc-input"
            label={type === "note" ? "Note" : "Description"}
            value={description}
            onChangeText={setDescription}
            placeholder="Optional details"
            multiline
          />
        ) : null}

        {type === "task" ? (
          <View style={{ gap: 8 }}>
            <Text style={s.label}>Priority</Text>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              {PRIORITIES.map((p) => (
                <Chip key={p} label={p} active={priority === p} onPress={() => setPriority(p)} testID={`priority-${p}`} />
              ))}
            </View>
          </View>
        ) : null}

        {type === "task" || type === "event" || type === "reminder" ? (
          <View style={{ gap: 8 }}>
            <Text style={s.label}>{type === "reminder" ? "Remind me" : type === "event" ? "Starts" : "Due"}</Text>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              {WHENS.map((w) => (
                <Chip key={w.key} label={w.label} active={whenKey === w.key} onPress={() => setWhenKey(whenKey === w.key ? null : w.key)} testID={`when-${w.key}`} />
              ))}
            </View>
          </View>
        ) : null}

        {type !== "project" && projects && projects.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text style={s.label}>Project</Text>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <Chip label="None" active={!projectId} onPress={() => setProjectId(null)} />
              {projects.map((p) => (
                <Chip key={p.id} label={p.name} active={projectId === p.id} onPress={() => setProjectId(p.id)} />
              ))}
            </View>
          </View>
        ) : null}

        <Button testID="item-save-button" title="Save" onPress={() => save.mutate()} loading={save.isPending} disabled={!canSave} style={{ marginTop: spacing.md }} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  label: { color: colors.onSurfaceTertiary, fontFamily: fonts.medium, fontSize: 13 },
}));
