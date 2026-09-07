import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { useAuth } from "@/src/auth";
import { useTheme } from "@/src/theme";
import { SageLogo } from "@/src/ui/logo";

export default function Index() {
  const { user, ready } = useAuth();
  const { colors } = useTheme();

  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", gap: 28 }}>
        <SageLogo size={64} />
        <ActivityIndicator color={colors.brandPrimary} />
      </View>
    );
  }
  return <Redirect href={user ? "/(tabs)/home" : "/(auth)/login"} />;
}
