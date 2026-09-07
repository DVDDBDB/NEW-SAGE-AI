// Shared audio helpers. Fixes silent recordings (iOS needs an active recording
// audio session) and reads the recorded file to base64 reliably on native
// (file system) and web (blob + FileReader).
import { AudioModule, setAudioModeAsync } from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import { Linking, Platform } from "react-native";

export async function ensureRecordingReady(): Promise<{ ok: boolean; blocked?: boolean }> {
  let perm = await AudioModule.getRecordingPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) perm = await AudioModule.requestRecordingPermissionsAsync();
  if (!perm.granted) {
    if (!perm.canAskAgain) Linking.openSettings().catch(() => {});
    return { ok: false, blocked: !perm.canAskAgain };
  }
  try {
    // Critical: iOS records silence unless the session allows recording.
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
  } catch {
    // non-fatal
  }
  return { ok: true };
}

export async function readAudioAsBase64(uri: string): Promise<{ base64: string; mime: string }> {
  if (Platform.OS === "web") {
    const blob = await (await fetch(uri)).blob();
    const mime = blob.type || "audio/webm";
    const base64 = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onloadend = () => resolve(((r.result as string) || "").split(",")[1] ?? "");
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
    return { base64, mime };
  }
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  // HIGH_QUALITY preset outputs .m4a (AAC in an MP4 container).
  return { base64, mime: "audio/mp4" };
}
