import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { api, getToken } from "@/src/api";
import { fmtDateTime } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { fileUri } from "@/src/upload";
import { Badge, Body, Button, Card, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { ScreenHeader } from "@/src/ui/screen";
import { useToast } from "@/src/ui/toast";

export default function DocumentDetail() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [token, setToken] = useState<string | null>(null);
  const [showText, setShowText] = useState(false);

  useEffect(() => {
    getToken().then(setToken);
  }, []);

  const { data, isLoading } = useQuery<any>({
    queryKey: ["document", id],
    queryFn: () => api.get(`/documents/${id}`),
  });

  const remove = useMutation({
    mutationFn: () => api.del(`/documents/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["documents"] });
      toast.show("Document deleted", "success");
      router.back();
    },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  const isImage = (data?.mime_type || "").startsWith("image/");
  const uri = data?.storage_path ? fileUri(data.storage_path, token) : "";

  return (
    <View style={s.root}>
      <ScreenHeader
        title={data?.title ?? "Document"}
        onBack={() => router.back()}
        right={
          <Pressable testID="doc-delete" onPress={() => remove.mutate()} hitSlop={10} style={s.iconBtn}>
            <Icon name="trash-outline" size={20} color={colors.error} />
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }}>
        {isLoading || !data ? (
          <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 40 }} />
        ) : (
          <>
            {uri ? (
              isImage ? (
                <Image testID="doc-image" source={{ uri }} style={s.image} contentFit="contain" transition={150} />
              ) : (
                <Pressable
                  testID="doc-open-file"
                  style={[s.image, s.fileBox]}
                  onPress={() => Linking.openURL(uri).catch(() => toast.show("Couldn't open file", "error"))}
                >
                  <Icon name="document-text" size={48} color={colors.brandPrimary} />
                  <Body>{Platform.OS === "web" ? "Open file" : "Tap to open"}</Body>
                  <Muted style={{ fontSize: 12 }}>{data.file_name}</Muted>
                </Pressable>
              )
            ) : null}

            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Muted style={{ fontSize: 12 }}>{fmtDateTime(data.created_at)}</Muted>
              <Badge label={String(data.doc_type).replace(/_/g, " ")} tone="brand" />
            </View>

            {data.extracted && Object.keys(data.extracted).length ? (
              <Card>
                <Text style={s.blockTitle}>Extracted details</Text>
                <View style={{ marginTop: spacing.sm, gap: 8 }}>
                  {Object.entries(data.extracted).map(([k, v]) => (
                    <View key={k} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                      <Muted style={{ textTransform: "capitalize" }}>{k.replace(/_/g, " ")}</Muted>
                      <Text style={s.val}>{String(v)}</Text>
                    </View>
                  ))}
                </View>
              </Card>
            ) : (
              <Card>
                <Muted>No structured fields were extracted from this document.</Muted>
              </Card>
            )}

            {data.text ? (
              <Card>
                <Pressable onPress={() => setShowText((v) => !v)} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text style={s.blockTitle}>Full text</Text>
                  <Icon name={showText ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
                </Pressable>
                {showText ? <Body style={{ marginTop: 10, fontSize: 13, color: colors.onSurfaceTertiary }}>{data.text}</Body> : null}
              </Card>
            ) : null}

            <Button testID="doc-review" title="Review suggestions in Inbox" icon="checkmark-done" variant="secondary" onPress={() => router.push("/(tabs)/inbox")} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  image: { width: "100%", height: 300, borderRadius: radius.lg, backgroundColor: colors.surfaceTertiary },
  fileBox: { alignItems: "center", justifyContent: "center", gap: 8 },
  blockTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  val: { flex: 1, textAlign: "right", color: colors.onSurface, fontFamily: fonts.medium, fontSize: 13 },
}));
