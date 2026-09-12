import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleProp,
  Text,
  TextInput,
  TextStyle,
  View,
  ViewStyle,
} from "react-native";

import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Icon, type IoniconName } from "@/src/ui/icon";

// ---------------------------------------------------------------- Text
export function TitleText({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const s = useKit();
  return <Text style={[s.title, style]}>{children}</Text>;
}
export function Heading({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const s = useKit();
  return <Text style={[s.heading, style]}>{children}</Text>;
}
export function Body({ children, style, numberOfLines }: { children: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  const s = useKit();
  return <Text numberOfLines={numberOfLines} style={[s.body, style]}>{children}</Text>;
}
export function Muted({ children, style, numberOfLines }: { children: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  const s = useKit();
  return <Text numberOfLines={numberOfLines} style={[s.muted, style]}>{children}</Text>;
}

// ---------------------------------------------------------------- Button
type BtnVariant = "primary" | "secondary" | "ghost" | "danger";
export function Button({
  title,
  onPress,
  loading,
  disabled,
  variant = "primary",
  icon,
  style,
  testID,
  full,
}: {
  title: string;
  onPress?: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: BtnVariant;
  icon?: IoniconName;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  full?: boolean;
}) {
  const { colors } = useTheme();
  const s = useKit();
  const bg =
    variant === "primary" ? colors.brandPrimary
      : variant === "danger" ? colors.error
      : variant === "secondary" ? colors.surfaceTertiary
      : "transparent";
  const fg =
    variant === "primary" ? colors.onBrandPrimary
      : variant === "danger" ? colors.onError
      : colors.onSurface;
  const isDisabled = disabled || loading;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: bg, opacity: isDisabled ? 0.5 : pressed ? 0.85 : 1 },
        variant === "ghost" && { borderWidth: 0 },
        full && { alignSelf: "stretch" },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={s.btnInner}>
          {icon ? <Icon name={icon} size={18} color={fg} /> : null}
          <Text style={[s.btnText, { color: fg }]}>{title}</Text>
        </View>
      )}
    </Pressable>
  );
}

// ---------------------------------------------------------------- Input
export function Input({
  value,
  onChangeText,
  placeholder,
  label,
  secureTextEntry,
  error,
  multiline,
  keyboardType,
  autoCapitalize,
  testID,
  onSubmitEditing,
  returnKeyType,
  style,
}: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  label?: string;
  secureTextEntry?: boolean;
  error?: string;
  multiline?: boolean;
  keyboardType?: "default" | "email-address" | "numeric" | "phone-pad";
  autoCapitalize?: "none" | "sentences" | "words";
  testID?: string;
  onSubmitEditing?: () => void;
  returnKeyType?: "done" | "next" | "go" | "send";
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const s = useKit();
  return (
    <View style={[{ gap: 6 }, style]}>
      {label ? <Text style={s.inputLabel}>{label}</Text> : null}
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        secureTextEntry={secureTextEntry}
        multiline={multiline}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        onSubmitEditing={onSubmitEditing}
        returnKeyType={returnKeyType}
        style={[s.input, multiline && { height: 120, textAlignVertical: "top" }, error ? { borderColor: colors.error } : null]}
      />
      {error ? <Text style={s.inputError}>{error}</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------- Card
export function Card({ children, style, onPress, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; testID?: string }) {
  const s = useKit();
  if (onPress) {
    return (
      <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [s.card, pressed && { opacity: 0.9 }, style]}>
        {children}
      </Pressable>
    );
  }
  return <View testID={testID} style={[s.card, style]}>{children}</View>;
}

// ---------------------------------------------------------------- Badge
export function Badge({ label, tone = "neutral" }: { label: string; tone?: "neutral" | "warning" | "error" | "success" | "info" | "brand" }) {
  const { colors } = useTheme();
  const map = {
    neutral: { bg: colors.surfaceTertiary, fg: colors.onSurfaceTertiary },
    warning: { bg: colors.warning, fg: colors.onWarning },
    error: { bg: colors.error, fg: colors.onError },
    success: { bg: colors.success, fg: colors.onSuccess },
    info: { bg: colors.info, fg: colors.onInfo },
    brand: { bg: colors.brandTertiary, fg: colors.onBrandTertiary },
  } as const;
  const c = map[tone];
  return (
    <View style={{ backgroundColor: c.bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, alignSelf: "flex-start" }}>
      <Text style={{ color: c.fg, fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 0.3 }}>{label}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- Section
export function SectionTitle({ title, actionLabel, onAction }: { title: string; actionLabel?: string; onAction?: () => void }) {
  const s = useKit();
  const { colors } = useTheme();
  return (
    <View style={s.sectionRow}>
      <Text style={s.sectionTitle}>{title}</Text>
      {actionLabel ? (
        <Pressable onPress={onAction} hitSlop={8}>
          <Text style={[s.sectionAction, { color: colors.brandPrimary }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- Empty
export function EmptyState({ icon = "sparkles-outline", title, subtitle, action }: { icon?: IoniconName; title: string; subtitle?: string; action?: ReactNode }) {
  const s = useKit();
  const { colors } = useTheme();
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}>
        <Icon name={icon} size={26} color={colors.muted} />
      </View>
      <Text style={s.emptyTitle}>{title}</Text>
      {subtitle ? <Text style={s.emptySub}>{subtitle}</Text> : null}
      {action ? <View style={{ marginTop: spacing.md }}>{action}</View> : null}
    </View>
  );
}

// ---------------------------------------------------------------- Chip
export function Chip({ label, active, onPress, testID }: { label: string; active?: boolean; onPress?: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={{
        height: 36,
        flexShrink: 0,
        paddingHorizontal: 16,
        borderRadius: radius.pill,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: active ? colors.brandPrimary : colors.surfaceTertiary,
        borderWidth: 1,
        borderColor: active ? colors.brandPrimary : colors.border,
      }}
    >
      <Text style={{ color: active ? colors.onBrandPrimary : colors.onSurfaceTertiary, fontFamily: fonts.semibold, fontSize: 13 }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.lg }}
      style={{ maxHeight: 56 }}
    >
      {children}
    </ScrollView>
  );
}

const useKit = makeStyles((colors) => ({
  title: { color: colors.onSurface, fontFamily: fonts.bold, fontSize: 28, letterSpacing: 0.2 },
  heading: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 18 },
  body: { color: colors.onSurface, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  muted: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
  btn: {
    minHeight: 52,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  btnInner: { flexDirection: "row", alignItems: "center", gap: 8 },
  btnText: { fontFamily: fonts.semibold, fontSize: 15 },
  inputLabel: { color: colors.onSurfaceTertiary, fontFamily: fonts.medium, fontSize: 13 },
  input: {
    backgroundColor: colors.surfaceTertiary,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    color: colors.onSurface,
    fontFamily: fonts.regular,
    fontSize: 15,
  },
  inputError: { color: colors.error, fontFamily: fonts.medium, fontSize: 12 },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm },
  sectionTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 16 },
  sectionAction: { fontFamily: fonts.semibold, fontSize: 13 },
  empty: { alignItems: "center", justifyContent: "center", paddingVertical: spacing.xxxl, gap: 6 },
  emptyIcon: {
    width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.surfaceTertiary, marginBottom: spacing.sm,
  },
  emptyTitle: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 16 },
  emptySub: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, textAlign: "center", maxWidth: 260 },
}));
