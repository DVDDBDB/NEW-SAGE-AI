import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, makeStyles, spacing, useTheme } from "@/src/theme";
import { Icon, type IoniconName } from "@/src/ui/icon";
import { Text } from "react-native";

export function HeaderIconButton({ icon, onPress, testID, badge }: { icon: IoniconName; onPress?: () => void; testID?: string; badge?: number }) {
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} hitSlop={8} style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary }}>
      <Icon name={icon} size={20} color={colors.onSurface} />
      {badge && badge > 0 ? (
        <View style={{ position: "absolute", top: 4, right: 4, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: colors.error, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 }}>
          <Text style={{ color: colors.onError, fontFamily: fonts.bold, fontSize: 9 }}>{badge > 9 ? "9+" : badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function ScreenHeader({
  title,
  subtitle,
  onBack,
  left,
  right,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  left?: ReactNode;
  right?: ReactNode;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.wrap, { paddingTop: insets.top + spacing.sm }]}>
      <View style={s.row}>
        <View style={s.side}>
          {onBack ? <HeaderIconButton icon="chevron-back" onPress={onBack} testID="header-back" /> : left}
        </View>
        <View style={s.center}>
          <Text numberOfLines={1} style={[s.title, { color: colors.onSurface }]}>{title}</Text>
          {subtitle ? <Text numberOfLines={1} style={[s.subtitle, { color: colors.muted }]}>{subtitle}</Text> : null}
        </View>
        <View style={[s.side, { alignItems: "flex-end" }]}>{right}</View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { backgroundColor: colors.surface, paddingHorizontal: spacing.lg, paddingBottom: spacing.md, borderBottomWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  side: { width: 84, justifyContent: "center" },
  center: { flex: 1, alignItems: "center" },
  title: { fontFamily: fonts.semibold, fontSize: 17 },
  subtitle: { fontFamily: fonts.regular, fontSize: 12, marginTop: 1 },
}));
