// Emergent-managed push notifications — device registration.
// Registers the native FCM/APNs token with the backend relay. Never blocks the
// app: push is unavailable on web and in Expo Go (needs a native/dev build).
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

const BASE = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api`;

export function pushSupported(): boolean {
  if (Platform.OS === "web") return false;
  // Expo Go cannot obtain a native device push token (removed in SDK 53+).
  if (Constants.appOwnership === "expo") return false;
  return true;
}

// Call on login and on every app open — tokens can rotate; the backend upserts.
export async function registerForPush(userId: string): Promise<void> {
  try {
    if (!pushSupported() || !Device.isDevice) return;
    const perm = await Notifications.getPermissionsAsync();
    let status = perm.status;
    if (status !== "granted" && perm.canAskAgain) {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== "granted") return;
    const tokenResp = await Notifications.getDevicePushTokenAsync();
    await fetch(`${BASE}/register-push`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: userId,
        platform: Platform.OS,
        device_token: String(tokenResp.data),
      }),
    }).catch(() => {});
  } catch {
    // Push must never break auth / app boot.
  }
}
