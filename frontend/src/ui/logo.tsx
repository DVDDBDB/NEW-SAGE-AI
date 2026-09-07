import Svg, { Circle, Path } from "react-native-svg";
import { View, Text, StyleSheet } from "react-native";

import { fonts, useTheme } from "@/src/theme";

// The Sage mark: an abstract "S" traced as two connected strokes — evoking a
// soundwave and a thread of memory/connection. Endpoints carry small nodes to
// suggest intelligence + connection.
export function SageMark({
  size = 40,
  stroke,
  background,
  rounded = true,
}: {
  size?: number;
  stroke?: string;
  background?: string;
  rounded?: boolean;
}) {
  const { colors } = useTheme();
  const strokeColor = stroke ?? colors.onBrandPrimary;
  const bg = background;
  const inner = size;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: rounded ? size * 0.28 : 0,
        backgroundColor: bg,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Svg width={inner * 0.72} height={inner * 0.72} viewBox="0 0 100 100">
        <Path
          d="M72 28 C72 16 44 12 34 28 C25 42 50 48 60 56 C72 66 62 86 38 82 C30 80.5 26 76 24 70"
          stroke={strokeColor}
          strokeWidth={9}
          strokeLinecap="round"
          fill="none"
        />
        <Circle cx="72" cy="28" r="5.5" fill={strokeColor} />
        <Circle cx="24" cy="70" r="5.5" fill={strokeColor} />
      </Svg>
    </View>
  );
}

export function SageLogo({
  size = 40,
  showWordmark = true,
  onBg = "brand",
}: {
  size?: number;
  showWordmark?: boolean;
  onBg?: "brand" | "surface" | "mono";
}) {
  const { colors } = useTheme();
  const background =
    onBg === "brand" ? colors.brandPrimary : onBg === "surface" ? colors.surfaceTertiary : "transparent";
  const stroke = onBg === "brand" ? colors.onBrandPrimary : colors.brandPrimary;
  return (
    <View style={styles.row}>
      <SageMark size={size} stroke={stroke} background={background} />
      {showWordmark ? (
        <Text style={[styles.word, { color: colors.onSurface, fontSize: size * 0.62 }]}>Sage</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  word: { fontFamily: fonts.bold, letterSpacing: 0.3 },
});
