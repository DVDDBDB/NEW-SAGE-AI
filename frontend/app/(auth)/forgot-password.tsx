import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/src/api";
import { makeStyles, spacing, useTheme } from "@/src/theme";
import { Body, Button, Card, Input, Muted, TitleText } from "@/src/ui/kit";
import { Icon } from "@/src/ui/icon";
import { useToast } from "@/src/ui/toast";

export default function ForgotPassword() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [step, setStep] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(false);

  const request = async () => {
    if (!email.trim()) return toast.show("Enter your email", "error");
    setLoading(true);
    try {
      const res = await api.post<{ message: string; reset_token?: string }>("/auth/forgot-password", { email: email.trim() });
      if (res.reset_token) setToken(res.reset_token);
      setStep(2);
      toast.show("Reset code generated", "success");
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Request failed", "error");
    } finally {
      setLoading(false);
    }
  };

  const reset = async () => {
    if (!token || newPassword.length < 8) return toast.show("Enter the code and a new 8+ char password", "error");
    setLoading(true);
    try {
      await api.post("/auth/reset-password", { token, new_password: newPassword });
      toast.show("Password updated. Please sign in.", "success");
      router.replace("/(auth)/login");
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : "Reset failed", "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <KeyboardAwareScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} bottomOffset={24} keyboardShouldPersistTaps="handled">
        <Button title="Back" variant="ghost" icon="chevron-back" onPress={() => router.back()} style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} />
        <TitleText style={{ marginTop: spacing.lg }}>Reset password</TitleText>
        <Muted style={{ marginTop: 6, marginBottom: spacing.xl }}>
          {step === 1 ? "We'll generate a secure reset code for your account." : "Enter your reset code and a new password."}
        </Muted>

        {step === 1 ? (
          <View style={{ gap: spacing.lg }}>
            <Input testID="forgot-email-input" label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
            <Button testID="forgot-request-button" title="Get reset code" onPress={request} loading={loading} />
          </View>
        ) : (
          <View style={{ gap: spacing.lg }}>
            {token ? (
              <Card style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
                <Icon name="key" size={18} color={colors.brandPrimary} />
                <View style={{ flex: 1 }}>
                  <Body style={{ fontSize: 13 }}>Email delivery isn&apos;t configured yet, so your reset code is shown here:</Body>
                  <Body selectable style={{ marginTop: 6, color: colors.brandPrimary }}>{token}</Body>
                </View>
              </Card>
            ) : null}
            <Input testID="forgot-token-input" label="Reset code" value={token} onChangeText={setToken} placeholder="Paste your reset code" autoCapitalize="none" />
            <Input testID="forgot-newpass-input" label="New password" value={newPassword} onChangeText={setNewPassword} placeholder="At least 8 characters" secureTextEntry />
            <Button testID="forgot-reset-button" title="Update password" onPress={reset} loading={loading} />
          </View>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  content: { paddingHorizontal: spacing.xl, flexGrow: 1 },
}));
