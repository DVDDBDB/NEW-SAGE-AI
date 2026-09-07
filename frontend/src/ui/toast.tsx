import { createContext, useCallback, useContext, useRef, useState, type PropsWithChildren } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, radius, useTheme } from "@/src/theme";
import { Icon, type IoniconName } from "@/src/ui/icon";

type ToastType = "success" | "error" | "info";
type ToastItem = { id: number; message: string; type: ToastType };

const ToastContext = createContext<{ show: (message: string, type?: ToastType) => void } | null>(null);

export function ToastProvider({ children }: PropsWithChildren) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const idRef = useRef(0);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  const show = useCallback((message: string, type: ToastType = "info") => {
    const id = ++idRef.current;
    setToast({ id, message, type });
    setTimeout(() => {
      setToast((cur) => (cur && cur.id === id ? null : cur));
    }, 2800);
  }, []);

  const iconMap: Record<ToastType, IoniconName> = {
    success: "checkmark-circle",
    error: "alert-circle",
    info: "information-circle",
  };
  const toneColor = toast
    ? toast.type === "success"
      ? colors.success
      : toast.type === "error"
      ? colors.error
      : colors.info
    : colors.info;

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      {toast ? (
        <Animated.View
          entering={FadeInUp.duration(220)}
          exiting={FadeOutUp.duration(180)}
          style={[styles.wrap, { top: insets.top + 8, pointerEvents: "none" }]}
        >
          <View style={[styles.toast, { backgroundColor: colors.surfaceInverse }]}>
            <Icon name={iconMap[toast.type]} size={20} color={toneColor} />
            <Text style={[styles.text, { color: colors.onSurfaceInverse }]} numberOfLines={2}>
              {toast.message}
            </Text>
          </View>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 16, right: 16, alignItems: "center", zIndex: 1000 },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.md,
    maxWidth: 480,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  text: { flex: 1, fontFamily: fonts.medium, fontSize: 14 },
});
