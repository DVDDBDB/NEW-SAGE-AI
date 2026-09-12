import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, Switch, Text, View } from "react-native";

import { api, getToken } from "@/src/api";
import { fmtDate, fmtDateTime } from "@/src/format";
import { shareFile } from "@/src/share";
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

  const keep = useMutation({
    mutationFn: (kept: boolean) => api.post(`/documents/${id}/keep`, { kept }),
    onSuccess: (_res, kept) => {
      qc.invalidateQueries({ queryKey: ["document", id] });
      qc.invalidateQueries({ queryKey: ["documents"] });
      toast.show(kept ? "Saved — won't auto-delete" : "Will auto-delete after 30 days", "success");
    },
    onError: (e: any) => toast.show(e?.message ?? "Failed", "error"),
  });

  const isImage = (data?.mime_type || "").startsWith("image/");
  const uri = data?.storage_path ? fileUri(data.storage_path, token) : "";
  const fileGone = !!data?.file_deleted;

  const onShare = async () => {
    if (data?.storage_path && !fileGone) {
      const ok = await shareFile(uri, data.file_name || `${data.title || "document"}`, data.mime_type);
      if (!ok) toast.show("Couldn't share this file", "error");
    } else {
      toast.show("The original file is no longer available to share", "info");
    }
  };

  return (
    <View style={s.root}>
      <ScreenHeader
        title={data?.title ?? "Document"}
        onBack={() => router.back()}
        right={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable testID="doc-share" onPress={onShare} hitSlop={10} style={s.iconBtn}>
              <Icon name="share-outline" size={20} color={colors.onSurface} />
            </Pressable>
            <Pressable testID="doc-delete" onPress={() => remove.mutate()} hitSlop={10} style={s.iconBtn}>
              <Icon name="trash-outline" size={20} color={colors.error} />
            </Pressable>
          </View>
        }
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md }}>
        {isLoading || !data ? (
          <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 40 }} />
        ) : (
          <>
            {fileGone ? (
              <Card testID="doc-file-deleted">
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Icon name="cloud-offline-outline" size={22} color={colors.muted} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.blockTitle}>Original removed</Text>
                    <Muted style={{ fontSize: 12 }}>The file was auto-deleted after 30 days. Extracted details are kept below.</Muted>
                  </View>
                </View>
              </Card>
            ) : uri ? (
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

            {data.expires_at && !fileGone ? (
              <Card testID="doc-retention">
                <View style={s.keepRow}>
                  <Icon name={data.kept ? "lock-closed" : "hourglass-outline"} size={20} color={data.kept ? colors.brandPrimary : colors.warning} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.blockTitle}>{data.kept ? "Kept — won't expire" : "Keep saved"}</Text>
                    <Muted style={{ fontSize: 12 }}>
                      {data.kept ? "This file is retained indefinitely." : `Original auto-deletes on ${fmtDate(data.expires_at)}. Turn on to keep it.`}
                    </Muted>
                  </View>
                  <Switch
                    testID="doc-keep-toggle"
                    value={!!data.kept}
                    onValueChange={(v) => keep.mutate(v)}
                    trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
                    thumbColor={colors.surfaceSecondary}
                  />
                </View>
              </Card>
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
  keepRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  blockTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 15 },
  val: { flex: 1, textAlign: "right", color: colors.onSurface, fontFamily: fonts.medium, fontSize: 13 },
}));
