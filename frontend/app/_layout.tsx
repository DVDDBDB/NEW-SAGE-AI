import "react-native-gesture-handler";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFonts } from "expo-font";
import * as Linking from "expo-linking";
import * as Notifications from "expo-notifications";
import { Stack, usePathname, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { Alert, LogBox, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ErrorBoundary } from "@/src/components/error-boundary";
import { queryClient } from "@/src/query-client";
import { AuthProvider, useAuth } from "@/src/auth";
import { registerForPush } from "@/src/push";
import { loadThemeMode, useTheme } from "@/src/theme";
import { ToastProvider } from "@/src/ui/toast";

LogBox.ignoreAllLogs(true);
SplashScreen.preventAutoHideAsync().catch(() => {});

// Foreground display behaviour — module scope, before any component.
if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}
// Android notification channel — module scope, before any push can arrive.
if (Platform.OS === "android") {
  Notifications.setNotificationChannelAsync("default", {
    name: "Default",
    importance: Notifications.AndroidImportance.MAX,
    sound: "default",
  }).catch(() => {});
}

function useProtectedRoute() {
  const { user, ready } = useAuth();
  const segments = useSegments();
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    const inAuth = segments[0] === "(auth)";
    if (!user && !inAuth) {
      // Remember a deep-linked destination so we can resume it after login.
      if (pathname && pathname !== "/" && !pathname.startsWith("/(auth)")) {
        AsyncStorage.setItem("pendingRoute", pathname).catch(() => {});
      }
      router.replace("/(auth)/login");
    }
  }, [user, ready, segments, pathname, router]);
}

function usePushNotifications() {
  const { user } = useAuth();
  const router = useRouter();

  // Register this device whenever we have a logged-in user.
  useEffect(() => {
    if (user?.id) registerForPush(user.id);
  }, [user?.id]);

  // Tap handling (warm + cold start) and denied-permission weekly nudge.
  useEffect(() => {
    if (Platform.OS === "web") return;
    const routeFrom = (data: any) => {
      const url = data?.deeplink || data?.action_url;
      if (!url) return;
      if (String(url).startsWith("http")) Linking.openURL(url).catch(() => {});
      else router.push(url);
    };
    const tapSub = Notifications.addNotificationResponseReceivedListener((response) => {
      routeFrom(response.notification.request.content.data || {});
    });
    Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) routeFrom(response.notification.request.content.data || {});
    });
    (async () => {
      try {
        const { status, canAskAgain } = await Notifications.getPermissionsAsync();
        if (status !== "denied" || canAskAgain) return;
        const lastNudge = await AsyncStorage.getItem("pushNudgeAt");
        const oneWeek = 7 * 24 * 60 * 60 * 1000;
        if (lastNudge && Date.now() - Number(lastNudge) <= oneWeek) return;
        Alert.alert(
          "Turn on notifications",
          "Enable notifications to get reminders, friend requests and updates from Sage.",
          [
            { text: "Later", style: "cancel", onPress: () => AsyncStorage.setItem("pushNudgeAt", String(Date.now())) },
            { text: "Open Settings", onPress: () => { AsyncStorage.setItem("pushNudgeAt", String(Date.now())); Linking.openSettings(); } },
          ],
        );
      } catch {
        /* noop */
      }
    })();
    return () => {
      tapSub.remove();
    };
  }, [router]);
}

function RootNavigator() {
  const { colors } = useTheme();
  useProtectedRoute();
  usePushNotifications();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.surface },
        animation: "fade",
      }}
    >
      <Stack.Screen name="record" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
      <Stack.Screen name="search" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
      <Stack.Screen name="compose" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
      <Stack.Screen name="meeting-record" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
      <Stack.Screen name="document-scan" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    "Manrope-Regular": require("../assets/fonts/Manrope-Regular.ttf"),
    "Manrope-Medium": require("../assets/fonts/Manrope-Medium.ttf"),
    "Manrope-SemiBold": require("../assets/fonts/Manrope-SemiBold.ttf"),
    "Manrope-Bold": require("../assets/fonts/Manrope-Bold.ttf"),
    Ionicons: require("@react-native-vector-icons/ionicons/fonts/Ionicons.ttf"),
  });

  useEffect(() => {
    loadThemeMode();
  }, []);

  useEffect(() => {
    if (fontsLoaded) SplashScreen.hideAsync().catch(() => {});
  }, [fontsLoaded]);

  if (!fontsLoaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <SafeAreaProvider>
          <ErrorBoundary>
            <QueryClientProvider client={queryClient}>
              <AuthProvider>
                <ToastProvider>
                  <RootNavigator />
                </ToastProvider>
              </AuthProvider>
            </QueryClientProvider>
          </ErrorBoundary>
        </SafeAreaProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
