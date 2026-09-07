import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { uploadDocument } from "@/src/upload";
import { Badge, Body, Button, Card, Muted } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { useToast } from "@/src/ui/toast";

type Picked = { uri: string; name: string; type: string; isImage: boolean };

export default function DocumentScan() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const [preview, setPreview] = useState<Picked | null>(null);
  const [processing, setProcessing] = useState(false);
  const [result, setResult] = useState<any | null>(null);

  const process = async (picked: Picked) => {
    setPreview(picked);
    setProcessing(true);
    setResult(null);
    try {
      const res = await uploadDocument(picked.uri, picked.name, picked.type);
      setResult(res);
      qc.invalidateQueries({ queryKey: ["documents"] });
      qc.invalidateQueries({ queryKey: ["reviews"] });
      if (res.ai_error) {
        toast.show("Saved. Sage couldn't read it right now — try again later.", "info");
      } else {
        toast.show("Document analyzed & saved", "success");
      }
    } catch (e: any) {
      toast.show(e?.message ?? "Upload failed", "error");
    } finally {
      setProcessing(false);
    }
  };

  const fromCamera = async () => {
    const perm = await ImagePicker.getCameraPermissionsAsync();
    const granted = perm.granted ? perm : perm.canAskAgain ? await ImagePicker.requestCameraPermissionsAsync() : perm;
    if (!granted.granted) {
      toast.show("Enable camera in Settings to scan documents", "error");
      Linking.openSettings().catch(() => {});
      return;
    }
    const res = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    const a = res.assets?.[0];
    if (!res.canceled && a) process({ uri: a.uri, name: a.fileName ?? `scan-${Date.now()}.jpg`, type: a.mimeType ?? "image/jpeg", isImage: true });
  };

  const fromGallery = async () => {
    const perm = await ImagePicker.getMediaLibraryPermissionsAsync();
    const granted = perm.granted ? perm : perm.canAskAgain ? await ImagePicker.requestMediaLibraryPermissionsAsync() : perm;
    if (!granted.granted) {
      toast.show("Allow photo access to pick a document", "error");
      Linking.openSettings().catch(() => {});
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({ quality: 0.7, mediaTypes: ["images"] });
    const a = res.assets?.[0];
    if (!res.canceled && a) process({ uri: a.uri, name: a.fileName ?? `photo-${Date.now()}.jpg`, type: a.mimeType ?? "image/jpeg", isImage: true });
  };

  const fromFiles = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ["image/*", "application/pdf"], copyToCacheDirectory: true });
    const a = res.assets?.[0];
    if (!res.canceled && a) {
      const type = a.mimeType ?? "application/octet-stream";
      process({ uri: a.uri, name: a.name ?? `file-${Date.now()}`, type, isImage: type.startsWith("image/") });
    }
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
          preview.isImage ? (
            <Image source={{ uri: preview.uri }} style={s.preview} contentFit="cover" />
          ) : (
            <View style={[s.preview, s.pdfPreview]}>
              <Icon name="document-text" size={44} color={colors.brandPrimary} />
              <Body numberOfLines={1} style={{ maxWidth: 240 }}>{preview.name}</Body>
            </View>
          )
        ) : (
          <View style={s.dropzone}>
            <Icon name="scan-outline" size={40} color={colors.muted} />
            <Muted style={{ textAlign: "center", maxWidth: 260 }}>Scan or upload a bill, ticket, invoice or PDF. Sage extracts the details and keeps the original safely stored.</Muted>
          </View>
        )}

        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          <Button testID="scan-camera" title="Camera" icon="camera" onPress={fromCamera} style={{ flex: 1 }} />
          <Button testID="scan-gallery" title="Gallery" icon="images" variant="secondary" onPress={fromGallery} style={{ flex: 1 }} />
          <Button testID="scan-files" title="Files" icon="folder" variant="secondary" onPress={fromFiles} style={{ flex: 1 }} />
        </View>

        {processing ? (
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <ActivityIndicator color={colors.brandPrimary} />
              <Muted>Uploading & reading your document…</Muted>
            </View>
          </Card>
        ) : null}

        {doc ? (
          <Card testID="scan-result">
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={s.docTitle} numberOfLines={1}>{doc.title}</Text>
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
            ) : (
              <Muted style={{ marginTop: 8 }}>
                {result?.ai_error ? "Saved to your library. Sage's AI is busy right now — open it later to extract details." : "No structured fields detected."}
              </Muted>
            )}
            <Button testID="scan-open" title="Open document" icon="open-outline" variant="secondary" onPress={() => router.replace(`/document/${doc.id}`)} style={{ marginTop: spacing.md }} />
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
  pdfPreview: { alignItems: "center", justifyContent: "center", gap: 10 },
  docTitle: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 17, flex: 1 },
  val: { flex: 1, textAlign: "right", color: colors.onSurface, fontFamily: fonts.medium, fontSize: 13 },
}));
