import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ApiError } from "@/src/api";
import { useAuth } from "@/src/auth";
import { fonts, makeStyles, spacing, useTheme } from "@/src/theme";
import { Body, Button, Input, Muted, TitleText } from "@/src/ui/kit";
import { SageLogo } from "@/src/ui/logo";
import { useToast } from "@/src/ui/toast";

export default function Login() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const onLogin = async () => {
    if (!email.trim() || !password) {
      toast.show("Enter your email and password", "error");
      return;
    }
    setLoading(true);
    try {
      await login(email.trim(), password);
      let target = "/(tabs)/home";
      try {
        const pending = await AsyncStorage.getItem("pendingRoute");
        if (pending) {
          await AsyncStorage.removeItem("pendingRoute");
          target = pending;
        }
      } catch {
        // ignore
      }
      router.replace(target as any);
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Login failed", "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <KeyboardAwareScrollView
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]}
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.header}>
          <SageLogo size={48} />
        </View>
        <TitleText style={{ marginTop: spacing.xxxl }}>Welcome back</TitleText>
        <Muted style={{ marginTop: 6, marginBottom: spacing.xl }}>
          Sign in to your Sage assistant. Your data stays in sync across every device.
        </Muted>

        <View style={{ gap: spacing.lg }}>
          <Input
            testID="login-email-input"
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <Input
            testID="login-password-input"
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="Your password"
            secureTextEntry
            returnKeyType="go"
            onSubmitEditing={onLogin}
          />
        </View>

        <Link href="/(auth)/forgot-password" style={[s.forgot, { color: colors.brandPrimary }]}>
          Forgot password?
        </Link>

        <Button testID="login-submit-button" title="Sign in" onPress={onLogin} loading={loading} style={{ marginTop: spacing.xl }} />

        <View style={s.footer}>
          <Body style={{ color: colors.muted }}>New to Sage? </Body>
          <Link href="/(auth)/signup" testID="go-to-signup" style={[s.footerLink, { color: colors.brandPrimary }]}>
            Create an account
          </Link>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  content: { paddingHorizontal: spacing.xl, flexGrow: 1 },
  header: { alignItems: "flex-start", marginTop: spacing.lg },
  forgot: { fontFamily: fonts.semibold, fontSize: 13, marginTop: spacing.lg, alignSelf: "flex-end" },
  footer: { flexDirection: "row", justifyContent: "center", marginTop: spacing.xxl },
  footerLink: { fontFamily: fonts.semibold, fontSize: 14 },
}));
