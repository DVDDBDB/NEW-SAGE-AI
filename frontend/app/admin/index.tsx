import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Switch, Text, View } from "react-native";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Button, Card, Input, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

type Tab = "overview" | "ai" | "plans" | "users" | "system";
const PLANS = ["free", "plus", "pro"];

export default function Admin() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("overview");

  const isAdmin = user?.role === "SUPER_ADMIN" || user?.role === "ADMIN";
  const dashboard = useQuery<any>({ queryKey: ["admin", "dashboard"], queryFn: () => api.get("/admin/dashboard"), enabled: isAdmin });
  const aiCfg = useQuery<any>({ queryKey: ["admin", "ai"], queryFn: () => api.get("/admin/ai-config"), enabled: isAdmin });
  const users = useQuery<any[]>({ queryKey: ["admin", "users"], queryFn: () => api.get("/admin/users"), enabled: isAdmin && tab === "users" });
  const system = useQuery<any>({ queryKey: ["admin", "system"], queryFn: () => api.get("/admin/system-status"), enabled: isAdmin && tab === "system" });
  const plans = useQuery<any[]>({ queryKey: ["admin", "plans"], queryFn: () => api.get("/admin/plans"), enabled: isAdmin && tab === "plans" });
  const features = useQuery<any[]>({ queryKey: ["admin", "features"], queryFn: () => api.get("/admin/features"), enabled: isAdmin && (tab === "plans" || tab === "users") });

  const [model, setModel] = useState("");
  const [confidence, setConfidence] = useState("");
  const [reviewMins, setReviewMins] = useState("");
  useEffect(() => {
    if (aiCfg.data) {
      setModel(aiCfg.data.gemini_model_text ?? "");
      setConfidence(String(aiCfg.data.ai_confidence_threshold ?? ""));
      setReviewMins(String(aiCfg.data.default_review_minutes ?? ""));
    }
  }, [aiCfg.data]);

  const saveAi = useMutation({
    mutationFn: (body: any) => api.patch("/admin/ai-config", body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "ai"] }); toast.show("AI config saved", "success"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });
  const updateUser = useMutation({
    mutationFn: ({ id, body }: { id: string; body: any }) => api.patch(`/admin/users/${id}`, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "users"] }); toast.show("User updated", "success"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });
  const savePlan = useMutation({
    mutationFn: ({ key, body }: { key: string; body: any }) => api.patch(`/admin/plans/${key}`, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "plans"] }); toast.show("Plan saved", "success"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });
  const createPlan = useMutation({
    mutationFn: (body: any) => api.post("/admin/plans", body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "plans"] }); setNewKey(""); setNewName(""); toast.show("Plan created", "success"); },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });
  const [newKey, setNewKey] = useState("");
  const [newName, setNewName] = useState("");
  const [expandedPlan, setExpandedPlan] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <View style={s.root}>
        <ScreenHeader title="Super Admin" onBack={() => router.back()} />
        <View style={{ padding: spacing.xl, alignItems: "center", gap: 10, marginTop: 40 }}>
          <Icon name="lock-closed" size={32} color={colors.error} />
          <Text style={s.name}>Access denied</Text>
          <Muted>This area is restricted to administrators.</Muted>
        </View>
      </View>
    );
  }

  const statusColor = (v: string) => (v === "operational" || v === "configured" ? colors.success : v === "error" ? colors.error : colors.warning);

  return (
    <View style={s.root}>
      <ScreenHeader title="Super Admin" onBack={() => router.back()} />
      <View style={s.tabs}>
        {(["overview", "ai", "plans", "users", "system"] as Tab[]).map((t) => (
          <Pressable key={t} testID={`admin-tab-${t}`} onPress={() => setTab(t)} style={[s.tab, tab === t && { backgroundColor: colors.brandPrimary }]}>
            <Text style={[s.tabText, { color: tab === t ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>{t[0].toUpperCase() + t.slice(1)}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }}>
        {tab === "overview" && dashboard.data ? (
          <>
            <View style={s.grid}>
              <Stat label="Users" value={dashboard.data.users} icon="people" />
              <Stat label="Active" value={dashboard.data.active_users} icon="pulse" />
              <Stat label="Projects" value={dashboard.data.projects} icon="albums" />
              <Stat label="Tasks" value={dashboard.data.tasks} icon="checkbox" />
              <Stat label="Meetings" value={dashboard.data.meetings} icon="mic" />
              <Stat label="Pending reviews" value={dashboard.data.pending_reviews} icon="shield-checkmark" />
            </View>
            <Card>
              <Text style={s.cardTitle}>Subscriptions</Text>
              <View style={{ flexDirection: "row", gap: spacing.xl, marginTop: spacing.sm }}>
                <View style={{ alignItems: "center" }}>
                  <Text style={s.bigNum}>{dashboard.data.paid_users ?? 0}</Text>
                  <Muted style={{ fontSize: 11 }}>Paid</Muted>
                </View>
                <View style={{ alignItems: "center" }}>
                  <Text style={s.bigNum}>{dashboard.data.free_users ?? 0}</Text>
                  <Muted style={{ fontSize: 11 }}>Free</Muted>
                </View>
                <View style={{ alignItems: "center" }}>
                  <Text style={s.bigNum}>{dashboard.data.temp_premium_users ?? 0}</Text>
                  <Muted style={{ fontSize: 11 }}>Temp premium</Muted>
                </View>
              </View>
              <View style={{ flexDirection: "row", gap: spacing.md, marginTop: spacing.md, flexWrap: "wrap" }}>
                {Object.entries(dashboard.data.by_plan).map(([k, v]) => (
                  <View key={k} style={{ alignItems: "center" }}>
                    <Text style={s.bigNum}>{String(v)}</Text>
                    <Muted style={{ textTransform: "uppercase", fontSize: 11 }}>{k}</Muted>
                  </View>
                ))}
              </View>
            </Card>
          </>
        ) : null}

        {tab === "plans" ? (
          <>
            <Card style={{ gap: spacing.sm }}>
              <Text style={s.cardTitle}>Create plan</Text>
              <Input testID="admin-plan-key" label="Key (e.g. business)" value={newKey} onChangeText={setNewKey} autoCapitalize="none" />
              <Input testID="admin-plan-name" label="Display name" value={newName} onChangeText={setNewName} />
              <Button testID="admin-plan-create" title="Create plan" onPress={() => newKey.trim() && createPlan.mutate({ key: newKey.trim(), name: newName.trim() || newKey.trim(), display_order: (plans.data?.length ?? 0) })} loading={createPlan.isPending} />
            </Card>
            {(plans.data ?? []).map((p) => {
              const open = expandedPlan === p.key;
              return (
                <Card key={p.key} testID={`admin-plan-${p.key}`}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.name}>{p.name} {p.recommended ? "★" : ""}</Text>
                      <Muted style={{ fontSize: 12 }}>{p.key} · {p.monthly_price_hint || "—"}</Muted>
                    </View>
                    <Switch
                      testID={`admin-plan-active-${p.key}`}
                      value={!!p.is_active}
                      onValueChange={(v) => savePlan.mutate({ key: p.key, body: { is_active: v } })}
                      trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
                      thumbColor={colors.surfaceSecondary}
                    />
                  </View>
                  <View style={{ flexDirection: "row", gap: 8, marginTop: spacing.sm }}>
                    <Button testID={`admin-plan-recommend-${p.key}`} title={p.recommended ? "Recommended" : "Mark recommended"} variant="secondary" onPress={() => savePlan.mutate({ key: p.key, body: { recommended: !p.recommended } })} style={{ flex: 1 }} />
                    <Button testID={`admin-plan-expand-${p.key}`} title={open ? "Hide features" : "Features"} variant="secondary" onPress={() => setExpandedPlan(open ? null : p.key)} style={{ flex: 1 }} />
                  </View>
                  {open ? (
                    <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
                      {(features.data ?? []).map((ft) => {
                        const cfg = (p.features ?? {})[ft.key] ?? { enabled: false, limit: null };
                        return (
                          <View key={ft.key} style={s.featRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={s.featName}>{ft.name}</Text>
                              <Muted style={{ fontSize: 11 }}>{ft.key}{ft.global_enabled ? "" : " · OFF (kill switch)"}</Muted>
                            </View>
                            <Input
                              testID={`admin-plan-${p.key}-limit-${ft.key}`}
                              value={cfg.limit == null ? "" : String(cfg.limit)}
                              onChangeText={(v) => {
                                const feats = { ...(p.features ?? {}) };
                                feats[ft.key] = { enabled: cfg.enabled, limit: v.trim() === "" ? null : parseInt(v) || 0 };
                                savePlan.mutate({ key: p.key, body: { features: feats } });
                              }}
                              placeholder="∞"
                              keyboardType="numeric"
                              style={{ width: 64 }}
                            />
                            <Switch
                              testID={`admin-plan-${p.key}-feat-${ft.key}`}
                              value={!!cfg.enabled}
                              onValueChange={(v) => {
                                const feats = { ...(p.features ?? {}) };
                                feats[ft.key] = { enabled: v, limit: cfg.limit ?? null };
                                savePlan.mutate({ key: p.key, body: { features: feats } });
                              }}
                              trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
                              thumbColor={colors.surfaceSecondary}
                            />
                          </View>
                        );
                      })}
                      <Muted style={{ fontSize: 11 }}>Leave the limit blank for unlimited. Changes save instantly.</Muted>
                    </View>
                  ) : null}
                </Card>
              );
            })}
          </>
        ) : null}

        {tab === "ai" ? (
          <>
            <Card>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={s.cardTitle}>Gemini status</Text>
                <Badge label={aiCfg.data?.gemini_status ?? "…"} tone={aiCfg.data?.gemini_status === "configured" ? "success" : "warning"} />
              </View>
              <Muted style={{ marginTop: 6 }}>The API key lives only in backend secrets — never shown here.</Muted>
            </Card>
            <Card>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>Global AI kill switch</Text>
                  <Muted>Disable all AI features instantly.</Muted>
                </View>
                <Switch
                  testID="admin-killswitch"
                  value={!!aiCfg.data?.ai_kill_switch}
                  onValueChange={(v) => saveAi.mutate({ ai_kill_switch: v })}
                  trackColor={{ true: colors.error, false: colors.surfaceTertiary }}
                  thumbColor={colors.surfaceSecondary}
                />
              </View>
            </Card>
            <Card style={{ gap: spacing.md }}>
              <Text style={s.cardTitle}>Model & thresholds</Text>
              <Input testID="admin-model" label="Gemini text model" value={model} onChangeText={setModel} autoCapitalize="none" />
              <Input testID="admin-confidence" label="AI confidence threshold (0-1)" value={confidence} onChangeText={setConfidence} keyboardType="numeric" />
              <Input testID="admin-review-mins" label="Default review minutes" value={reviewMins} onChangeText={setReviewMins} keyboardType="numeric" />
              <Button
                testID="admin-save-ai"
                title="Save AI config"
                onPress={() => saveAi.mutate({ gemini_model_text: model, gemini_model_multimodal: model, ai_confidence_threshold: parseFloat(confidence) || 0.55, default_review_minutes: parseInt(reviewMins) || 120 })}
                loading={saveAi.isPending}
              />
            </Card>
          </>
        ) : null}

        {tab === "users" ? (
          (users.data ?? []).map((u) => (
            <Card key={u.id} testID={`admin-user-${u.id}`}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{u.name || u.email}</Text>
                  <Muted style={{ fontSize: 12 }}>{u.email} · {u.role}</Muted>
                </View>
                <Switch
                  testID={`admin-user-active-${u.id}`}
                  value={u.is_active}
                  onValueChange={(v) => updateUser.mutate({ id: u.id, body: { is_active: v } })}
                  trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
                  thumbColor={colors.surfaceSecondary}
                />
              </View>
              <View style={{ flexDirection: "row", gap: 8, marginTop: spacing.sm }}>
                {PLANS.map((p) => (
                  <Pressable key={p} testID={`admin-user-plan-${u.id}-${p}`} onPress={() => updateUser.mutate({ id: u.id, body: { plan_key: p } })} style={[s.planChip, u.plan_key === p && { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }]}>
                    <Text style={[s.planChipText, { color: u.plan_key === p ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>{p}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={{ flexDirection: "row", gap: 8, marginTop: spacing.sm }}>
                <Button
                  testID={`admin-user-grant-${u.id}`}
                  title="Grant premium 30d"
                  variant="secondary"
                  onPress={() => updateUser.mutate({ id: u.id, body: { temp_premium_until: new Date(Date.now() + 30 * 864e5).toISOString() } })}
                  style={{ flex: 1 }}
                />
                {u.temp_premium_until ? (
                  <Button testID={`admin-user-clear-${u.id}`} title="Clear" variant="secondary" onPress={() => updateUser.mutate({ id: u.id, body: { temp_premium_until: null } })} style={{ flex: 0.6 }} />
                ) : null}
              </View>
              {u.temp_premium_until ? <Muted style={{ fontSize: 11, marginTop: 4 }}>Temp premium until {new Date(u.temp_premium_until).toLocaleDateString()}</Muted> : null}
              <Text style={[s.label, { marginTop: spacing.sm }]}>Feature overrides</Text>
              <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                {(features.data ?? []).slice(0, 10).map((ft) => {
                  const on = (u.feature_overrides ?? {})[ft.key] === true;
                  return (
                    <Pressable
                      key={ft.key}
                      testID={`admin-user-ov-${u.id}-${ft.key}`}
                      onPress={() => updateUser.mutate({ id: u.id, body: { feature_overrides: { ...(u.feature_overrides ?? {}), [ft.key]: !on } } })}
                      style={[s.ovChip, on && { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }]}
                    >
                      <Text style={[s.ovText, { color: on ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>{ft.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </Card>
          ))
        ) : null}

        {tab === "system" && system.data ? (
          <Card>
            {Object.entries(system.data).map(([k, v]) => (
              <View key={k} style={s.sysRow}>
                <Text style={s.sysLabel}>{k.replace(/_/g, " ")}</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: statusColor(String(v)) }} />
                  <Text style={[s.sysVal, { color: statusColor(String(v)) }]}>{String(v)}</Text>
                </View>
              </View>
            ))}
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Stat({ label, value, icon }: { label: string; value: number; icon: any }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.stat}>
      <Icon name={icon} size={20} color={colors.brandPrimary} />
      <Text style={s.bigNum}>{value ?? 0}</Text>
      <Muted style={{ fontSize: 12 }}>{label}</Muted>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  tabs: { flexDirection: "row", gap: 6, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  tab: { flex: 1, paddingVertical: 9, borderRadius: radius.md, alignItems: "center", backgroundColor: colors.surfaceTertiary },
  tabText: { fontFamily: fonts.semibold, fontSize: 12.5 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  stat: { width: "47%", flexGrow: 1, backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: 6 },
  bigNum: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 24 },
  cardTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  name: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  planChip: { paddingHorizontal: 14, height: 32, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary, borderWidth: 1, borderColor: colors.border },
  planChipText: { fontFamily: fonts.semibold, fontSize: 12, textTransform: "uppercase" },
  label: { color: colors.onSurfaceTertiary, fontFamily: fonts.medium, fontSize: 12 },
  featRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  featName: { color: colors.onSurface, fontFamily: fonts.medium, fontSize: 13.5 },
  ovChip: { paddingHorizontal: 10, height: 28, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary, borderWidth: 1, borderColor: colors.border },
  ovText: { fontFamily: fonts.medium, fontSize: 11 },
  sysRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12 },
  sysLabel: { color: colors.onSurface, fontFamily: fonts.medium, fontSize: 14, textTransform: "capitalize" },
  sysVal: { fontFamily: fonts.semibold, fontSize: 13, textTransform: "capitalize" },
}));
