// SAGE design tokens. Deep graphite/midnight dark + warm off-white light,
// subtle sage accent. Keys match the "color" block of design_guidelines.json.
// Build styles with makeStyles() and read colors via useTheme().

import { useMemo } from "react";
import { Appearance, StyleSheet, useColorScheme } from "react-native";

import { storage } from "@/src/utils/storage";

export type ColorScheme = "light" | "dark";

const light = {
  surface: "#F7F7F5",
  onSurface: "#1A1A1A",
  surfaceSecondary: "#FFFFFF",
  onSurfaceSecondary: "#1A1A1A",
  surfaceTertiary: "#EFEFED",
  onSurfaceTertiary: "#4A4A4A",
  surfaceInverse: "#0F1012",
  onSurfaceInverse: "#F7F7F5",
  brand: "#7D8F7B",
  onBrand: "#FFFFFF",
  brandPrimary: "#7D8F7B",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#9BAE99",
  onBrandSecondary: "#1A1A1A",
  brandTertiary: "#E9ECE8",
  onBrandTertiary: "#2E362D",
  success: "#5F7A5C",
  onSuccess: "#FFFFFF",
  warning: "#C99450",
  onWarning: "#FFFFFF",
  error: "#9E4F4F",
  onError: "#FFFFFF",
  info: "#627581",
  onInfo: "#FFFFFF",
  border: "#E5E5E5",
  borderStrong: "#D4D4D4",
  divider: "#E5E5E5",
  muted: "#737373",
};

const dark: typeof light = {
  surface: "#0F1012",
  onSurface: "#EFEFED",
  surfaceSecondary: "#1A1B1E",
  onSurfaceSecondary: "#EFEFED",
  surfaceTertiary: "#25262B",
  onSurfaceTertiary: "#A1A1AA",
  surfaceInverse: "#F7F7F5",
  onSurfaceInverse: "#0F1012",
  brand: "#8FA38C",
  onBrand: "#0F1012",
  brandPrimary: "#8FA38C",
  onBrandPrimary: "#0F1012",
  brandSecondary: "#6A7B68",
  onBrandSecondary: "#EFEFED",
  brandTertiary: "#232B22",
  onBrandTertiary: "#9CB599",
  success: "#8FA38C",
  onSuccess: "#0F1012",
  warning: "#D4A360",
  onWarning: "#0F1012",
  error: "#B25F5F",
  onError: "#0F1012",
  info: "#7C93A1",
  onInfo: "#0F1012",
  border: "#2B2D31",
  borderStrong: "#3F4247",
  divider: "#2B2D31",
  muted: "#A1A1AA",
};

export type ThemeColors = typeof light;

export const defaultScheme = "dark" satisfies ColorScheme;

export const themes: { light: ThemeColors; dark: ThemeColors } = { light, dark };

// Manrope font families (loaded in app/_layout.tsx via expo-font).
export const fonts = {
  regular: "Manrope-Regular",
  medium: "Manrope-Medium",
  semibold: "Manrope-SemiBold",
  bold: "Manrope-Bold",
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 };
export const radius = { sm: 6, md: 12, lg: 20, xl: 28, pill: 999 };

export type ThemeMode = "light" | "dark" | "system";
const THEME_KEY = "sage_theme_mode";

export function applyThemeMode(mode: ThemeMode) {
  Appearance.setColorScheme?.(mode === "system" ? null : mode);
}

export async function loadThemeMode(): Promise<ThemeMode> {
  const mode = (await storage.getItem<string>(THEME_KEY, "dark")) as ThemeMode;
  applyThemeMode(mode);
  return mode;
}

export async function saveThemeMode(mode: ThemeMode) {
  await storage.setItem(THEME_KEY, mode);
  applyThemeMode(mode);
}

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  const system = useColorScheme();
  const scheme: ColorScheme = system && themes[system] ? system : defaultScheme;
  return { scheme, colors: themes[scheme] ?? themes.dark };
}

export function makeStyles<
  T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>,
>(factory: (colors: ThemeColors) => T & StyleSheet.NamedStyles<any>): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}
