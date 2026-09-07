import { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { Tabs, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, useTheme } from "@/src/theme";
import { Icon, type IoniconName } from "@/src/ui/icon";

const ORDER: { name: string; label: string; icon: IoniconName }[] = [
  { name: "home", label: "Home", icon: "home" },
  { name: "projects", label: "Projects", icon: "albums" },
  { name: "calendar", label: "Calendar", icon: "calendar" },
  { name: "inbox", label: "Inbox", icon: "file-tray-full" },
];

function SageTabBar({ state, navigation }: BottomTabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const renderTab = (routeName: string, label: string, icon: IoniconName) => {
    const routeIndex = state.routes.findIndex((r) => r.name === routeName);
    const focused = state.index === routeIndex;
    const onPress = () => {
      Haptics.selectionAsync().catch(() => {});
      const event = navigation.emit({ type: "tabPress", target: state.routes[routeIndex].key, canPreventDefault: true });
      if (!focused && !event.defaultPrevented) navigation.navigate(routeName);
    };
    return (
      <Pressable key={routeName} testID={`tab-${routeName}`} onPress={onPress} style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 3 }}>
        <Icon name={(focused ? icon : (`${icon}-outline` as IoniconName))} size={22} color={focused ? colors.brandPrimary : colors.muted} />
        <Text style={{ fontFamily: focused ? fonts.semibold : fonts.medium, fontSize: 10.5, color: focused ? colors.brandPrimary : colors.muted }}>{label}</Text>
      </Pressable>
    );
  };

  const openMic = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    router.push("/record");
  };

  return (
    <View style={{ backgroundColor: colors.surfaceSecondary, borderTopWidth: 1, borderTopColor: colors.border, paddingBottom: insets.bottom, paddingTop: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", height: 56 }}>
        {renderTab("home", "Home", "home")}
        {renderTab("projects", "Projects", "albums")}
        <View style={{ width: 72, alignItems: "center" }}>
          <Pressable
            testID="tab-mic-button"
            onPress={openMic}
            style={{
              position: "absolute",
              top: -30,
              width: 62,
              height: 62,
              borderRadius: 31,
              backgroundColor: colors.brandPrimary,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 4,
              borderColor: colors.surface,
              shadowColor: colors.brandPrimary,
              shadowOpacity: 0.45,
              shadowRadius: 14,
              shadowOffset: { width: 0, height: 6 },
              elevation: 8,
            }}
          >
            <Icon name="mic" size={26} color={colors.onBrandPrimary} />
          </Pressable>
        </View>
        {renderTab("calendar", "Calendar", "calendar")}
        {renderTab("inbox", "Inbox", "file-tray-full")}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <SageTabBar {...props} />} screenOptions={{ headerShown: false }}>
      {ORDER.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.label }} />
      ))}
    </Tabs>
  );
}
