import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { Image } from "expo-image";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/src/api";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Badge, Body, Button, Card, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { useToast } from "@/src/ui/toast";

export default function DocumentScan() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const [preview, setPreview] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [result, setResult] = useState<any | null>(null);

  const process = async (asset: ImagePicker.ImagePickerAsset) => {
    if (!asset.base64) return toast.show("Could not read image", "error");
    setPreview(asset.uri);
    setProcessing(true);
    setResult(null);
    try {
      const res = await api.post<any>("/documents/extract", {
        image_base64: asset.base64,
        mime_type: asset.mimeType ?? "image/jpeg",
      });
      setResult(res);
      qc.invalidateQueries({ queryKey: ["documents"] });
      qc.invalidateQueries({ queryKey: ["reviews"] });
      toast.show("Document analyzed", "success");
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Analysis failed", "error");
    } finally {
      setProcessing(false);
    }
  };

  const fromCamera = async () => {
    const perm = await ImagePicker.getCameraPermissionsAsync();
    const granted = perm.granted ? perm : (perm.canAskAgain ? await ImagePicker.requestCameraPermissionsAsync() : perm);
    if (!granted.granted) {
      toast.show("Enable camera in Settings to scan documents", "error");
      Linking.openSettings().catch(() => {});
      return;
    }
    const res = await ImagePicker.launchCameraAsync({ base64: true, quality: 0.6 });
    if (!res.canceled && res.assets[0]) process(res.assets[0]);
  };

  const fromGallery = async () => {
    const perm = await ImagePicker.getMediaLibraryPermissionsAsync();
    const granted = perm.granted ? perm : (perm.canAskAgain ? await ImagePicker.requestMediaLibraryPermissionsAsync() : perm);
    if (!granted.granted) {
      toast.show("Allow photo access to pick a document", "error");
      Linking.openSettings().catch(() => {});
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({ base64: true, quality: 0.6, mediaTypes: "images" });
    if (!res.canceled && res.assets[0]) process(res.assets[0]);
  };

  const doc = result?.document;
  const suggestions = result?.reviews ?? [];

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
        <Text style={s.title}>Scan Document</Text>
        <Pressable testID="scan-close" onPress={() => router.back()} hitSlop={10} style={s.close}>
          <Icon name="close" size={22} color={colors.onSurface} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: insets.bottom + spacing.xxl }}>
        {preview ? (
          <Image source={{ uri: preview }} style={s.preview} contentFit="cover" />
        ) : (
          <View style={s.dropzone}>
            <Icon name="scan-outline" size={40} color={colors.muted} />
            <Muted style={{ textAlign: "center", maxWidth: 260 }}>Scan a bill, ticket, invoice or any document. Sage extracts the key details.</Muted>
          </View>
        )}

        <View style={{ flexDirection: "row", gap: spacing.md }}>
          <Button testID="scan-camera" title="Camera" icon="camera" onPress={fromCamera} style={{ flex: 1 }} />
          <Button testID="scan-gallery" title="Gallery" icon="images" variant="secondary" onPress={fromGallery} style={{ flex: 1 }} />
        </View>

        {processing ? <Card><Muted>Sage is reading your document…</Muted></Card> : null}

        {doc ? (
          <Card testID="scan-result">
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={s.docTitle}>{doc.title}</Text>
              <Badge label={String(doc.doc_type).replace(/_/g, " ")} tone="brand" />
            </View>
            {doc.extracted && Object.keys(doc.extracted).length ? (
              <View style={{ marginTop: spacing.md, gap: 6 }}>
                {Object.entries(doc.extracted).map(([k, v]) => (
                  <View key={k} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                    <Muted style={{ textTransform: "capitalize" }}>{k.replace(/_/g, " ")}</Muted>
                    <Text style={s.val} numberOfLines={1}>{String(v)}</Text>
                  </View>
                ))}
              </View>
            ) : <Muted style={{ marginTop: 8 }}>No structured fields detected.</Muted>}
          </Card>
        ) : null}

        {suggestions.length > 0 ? (
          <Card>
            <Body style={{ fontFamily: fonts.semibold }}>Sage suggested {suggestions.length} action(s)</Body>
            <Muted style={{ marginTop: 4 }}>Review and approve them in your Inbox.</Muted>
            <Button testID="scan-review" title="Review in Inbox" variant="secondary" onPress={() => router.replace("/(tabs)/inbox")} style={{ marginTop: spacing.md }} />
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 22 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  dropzone: { height: 200, borderRadius: radius.lg, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.border, alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: colors.surfaceSecondary },
  preview: { height: 220, borderRadius: radius.lg, backgroundColor: colors.surfaceTertiary },
  docTitle: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 17, flex: 1 },
  val: { flex: 1, textAlign: "right", color: colors.onSurface, fontFamily: fonts.medium, fontSize: 13 },
}));
