import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ApiError } from "@/src/api";
import { useAuth } from "@/src/auth";
import { fonts, makeStyles, spacing, useTheme } from "@/src/theme";
import { Body, Button, Input, Muted, TitleText } from "@/src/ui/kit";
import { SageLogo } from "@/src/ui/logo";
import { useToast } from "@/src/ui/toast";

export default function Signup() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { signup } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const onSignup = async () => {
    if (!email.trim() || password.length < 8) {
      toast.show("Enter an email and a password with 8+ characters", "error");
      return;
    }
    setLoading(true);
    try {
      await signup(email.trim(), password, name.trim());
      router.replace("/(tabs)/home");
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Sign up failed", "error");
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
        <TitleText style={{ marginTop: spacing.xxxl }}>Create your Sage</TitleText>
        <Muted style={{ marginTop: 6, marginBottom: spacing.xl }}>
          Your intelligent personal assistant for tasks, meetings, memory and more.
        </Muted>

        <View style={{ gap: spacing.lg }}>
          <Input testID="signup-name-input" label="Name" value={name} onChangeText={setName} placeholder="Your name" autoCapitalize="words" />
          <Input
            testID="signup-email-input"
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
          />
          <Input
            testID="signup-password-input"
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="At least 8 characters"
            secureTextEntry
            returnKeyType="go"
            onSubmitEditing={onSignup}
          />
        </View>

        <Button testID="signup-submit-button" title="Create account" onPress={onSignup} loading={loading} style={{ marginTop: spacing.xl }} />

        <Muted style={{ marginTop: spacing.lg, textAlign: "center" }}>
          By continuing you agree to Sage&apos;s Terms and Privacy Policy.
        </Muted>

        <View style={s.footer}>
          <Body style={{ color: colors.muted }}>Already have an account? </Body>
          <Link href="/(auth)/login" testID="go-to-login" style={[s.footerLink, { color: colors.brandPrimary }]}>
            Sign in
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
  footer: { flexDirection: "row", justifyContent: "center", marginTop: spacing.xxl },
  footerLink: { fontFamily: fonts.semibold, fontSize: 14 },
}));
