import { useEffect } from "react";
import { Pressable, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  cancelAnimation,
} from "react-native-reanimated";

import { useTheme } from "@/src/theme";
import { Icon } from "@/src/ui/icon";

// Premium "Ask Sage" voice orb. Concentric halo rings pulse when active.
export function VoiceOrb({
  size = 180,
  active = false,
  onPress,
  testID,
  icon = "mic",
}: {
  size?: number;
  active?: boolean;
  onPress?: () => void;
  testID?: string;
  icon?: "mic" | "sparkles" | "stop";
}) {
  const { colors } = useTheme();
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (active) {
      pulse.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.ease) }), -1, true);
    } else {
      cancelAnimation(pulse);
      pulse.value = withTiming(0, { duration: 300 });
    }
  }, [active, pulse]);

  const ring1 = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + pulse.value * 0.18 }],
    opacity: 0.35 - pulse.value * 0.2,
  }));
  const ring2 = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + pulse.value * 0.34 }],
    opacity: 0.22 - pulse.value * 0.16,
  }));

  const ic = icon === "mic" ? "mic" : icon === "stop" ? "stop" : "sparkles";

  return (
    <Pressable testID={testID} onPress={onPress} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={[{ position: "absolute", width: size, height: size, borderRadius: size / 2, backgroundColor: colors.brandPrimary }, ring2]} />
      <Animated.View style={[{ position: "absolute", width: size * 0.82, height: size * 0.82, borderRadius: size, backgroundColor: colors.brandPrimary }, ring1]} />
      <View
        style={{
          width: size * 0.62,
          height: size * 0.62,
          borderRadius: size,
          overflow: "hidden",
          shadowColor: colors.brandPrimary,
          shadowOpacity: 0.5,
          shadowRadius: 24,
          shadowOffset: { width: 0, height: 8 },
          elevation: 10,
        }}
      >
        <LinearGradient
          colors={[colors.brandSecondary, colors.brandPrimary]}
          start={{ x: 0.2, y: 0 }}
          end={{ x: 0.8, y: 1 }}
          style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name={ic as any} size={size * 0.24} color={colors.onBrandPrimary} />
        </LinearGradient>
      </View>
    </Pressable>
  );
}
