import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Button, Card, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

const USAGE_LABELS: Record<string, string> = {
  ai_search_queries: "AI searches",
  ai_calls: "AI actions",
  document_pages: "Document pages",
  transcription_minutes: "Transcription minutes",
};

export default function Subscription() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const { user } = useAuth();

  const { data: plans } = useQuery<any[]>({ queryKey: ["plans"], queryFn: () => api.get("/plans") });
  const { data: ent } = useQuery<any>({ queryKey: ["entitlements"], queryFn: () => api.get("/ai/entitlements") });

  return (
    <View style={s.root}>
      <ScreenHeader title="Subscription" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg }}>
        <Card>
          <Text style={s.currentLabel}>Current plan</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 }}>
            <Text style={s.currentPlan}>{ent?.plan_name ?? user?.plan_key}</Text>
            <Badge label="Active" tone="success" />
          </View>
          {ent?.usage ? (
            <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
              {Object.entries(ent.usage).map(([k, v]) => (
                <View key={k} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Muted>{USAGE_LABELS[k] ?? k}</Muted>
                  <Text style={s.usageVal}>{String(v)} this month</Text>
                </View>
              ))}
            </View>
          ) : null}
        </Card>

        {(plans ?? []).map((p) => {
          const current = p.key === user?.plan_key;
          const enabledFeatures = Object.entries(p.features || {}).filter(([, v]: any) => v.enabled).slice(0, 6);
          return (
            <Card key={p.key} testID={`plan-${p.key}`} style={p.recommended ? { borderColor: colors.brandPrimary, borderWidth: 2 } : undefined}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={s.planName}>{p.name}</Text>
                {p.recommended ? <Badge label="Recommended" tone="brand" /> : null}
              </View>
              {p.description ? <Muted style={{ marginTop: 4 }}>{p.description}</Muted> : null}
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 4, marginTop: spacing.sm }}>
                <Text style={s.price}>{p.monthly_price_hint || "$0"}</Text>
                <Muted style={{ marginBottom: 3 }}>/mo · {p.annual_price_hint || "$0"}/yr</Muted>
              </View>
              <View style={{ marginTop: spacing.md, gap: 6 }}>
                {enabledFeatures.map(([k]) => (
                  <View key={k} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Icon name="checkmark-circle" size={16} color={colors.success} />
                    <Text style={s.feat}>{k.replace(/_/g, " ")}</Text>
                  </View>
                ))}
              </View>
              <Button
                testID={`plan-cta-${p.key}`}
                title={current ? "Current plan" : "Upgrade"}
                variant={current ? "secondary" : "primary"}
                disabled={current}
                onPress={() => toast.show("In-app purchases require store configuration (RevenueCat).", "info")}
                style={{ marginTop: spacing.md }}
              />
            </Card>
          );
        })}

        <Button title="Restore purchases" variant="ghost" onPress={() => toast.show("Store configuration required", "info")} />
        <Muted style={{ textAlign: "center" }}>
          Prices are set in the App Store / Play Store. Subscription billing activates once store products are configured.
        </Muted>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  currentLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 12, textTransform: "uppercase", letterSpacing: 0.5 },
  currentPlan: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 22 },
  usageVal: { color: colors.onSurface, fontFamily: fonts.medium, fontSize: 13 },
  planName: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 18 },
  price: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 24 },
  feat: { color: colors.onSurface, fontFamily: fonts.regular, fontSize: 14, textTransform: "capitalize" },
}));
