// Native share helpers. Text uses the OS share sheet; files are downloaded to
// cache then shared via expo-sharing. Web falls back to opening the URL.
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Platform, Share } from "react-native";

export async function shareText(message: string, title?: string): Promise<void> {
  if (!message?.trim()) return;
  try {
    await Share.share(Platform.OS === "ios" ? { message, title } : { message });
  } catch {
    // user cancelled
  }
}

function sanitize(name: string): string {
  return (name || "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "file";
}

// url = authenticated backend file URL (token in query string).
export async function shareFile(url: string, fileName: string, mime?: string): Promise<boolean> {
  if (!url) return false;
  if (Platform.OS === "web") {
    try {
      (globalThis as any).open?.(url, "_blank");
      return true;
    } catch {
      return false;
    }
  }
  try {
    const target = `${FileSystem.cacheDirectory}${sanitize(fileName)}`;
    const res = await FileSystem.downloadAsync(url, target);
    const available = await Sharing.isAvailableAsync();
    if (!available) {
      await shareText(res.uri);
      return true;
    }
    await Sharing.shareAsync(res.uri, { mimeType: mime, dialogTitle: fileName, UTI: mime });
    return true;
  } catch {
    return false;
  }
}
