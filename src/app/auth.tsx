import React, { useState } from "react";
import { View, Text, TextInput, Pressable, KeyboardAvoidingView, Platform } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";
import { getProfile } from "../lib/profiles";
import { isValidEmail, isValidPassword } from "../lib/validation";
import { t } from "../i18n";
import Icon from "../components/Icon";
import Toast from "../components/Toast";
import { useToast } from "../lib/use-toast";
import { Colors } from "../constants/colors";

export default function AuthScreen() {
  const router = useRouter();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSignUp = async () => {
    if (!email.trim() || !password) {
      setError(t("auth.enterEmailAndPassword"));
      return;
    }
    if (!isValidEmail(email)) {
      setError(t("auth.enterValidEmail"));
      return;
    }
    if (!isValidPassword(password)) {
      setError(t("auth.passwordTooShort"));
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data, error: authError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
      });
      if (authError) {
        toast.showError(authError.message);
        return;
      }
      if (!data.user) return;
      getProfile(data.user.id)
        .then((profile) => {
          router.replace(profile?.display_name ? "/home" : ("/onboarding" as never));
        })
        .catch(() => {
          toast.showError(t("common.error"));
          router.replace("/onboarding" as never);
        });
    } catch (err) {
      toast.showError(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View className="flex-1 bg-surface">
      <SafeAreaView edges={["top"]} className="flex-1">
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1 px-margin-page justify-center"
        >
          <View className="items-center mb-10">
            <View className="w-16 h-16 rounded-full bg-primary-container/20 items-center justify-center mb-6">
              <Icon name="auto_stories" size={32} color={Colors.primary} />
            </View>
            <Text className="font-display text-headline-lg-mobile text-on-surface text-center">
              {t("auth.createAccount")}
            </Text>
            <Text className="font-body-md text-on-surface-variant text-center mt-3">
              {t("auth.enterEmailChoosePassword")}
            </Text>
          </View>

          <View className="bg-surface-container-low rounded-xl px-4 py-3 mb-3">
            <TextInput
              className="font-body-md text-on-surface"
              placeholder={t("auth.emailPlaceholder")}
              placeholderTextColor={Colors.outline}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
            />
          </View>

          <View className="bg-surface-container-low rounded-xl px-4 py-3 mb-4">
            <TextInput
              className="font-body-md text-on-surface"
              placeholder={t("auth.newPasswordPlaceholder")}
              placeholderTextColor={Colors.outline}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="new-password"
            />
          </View>

          {error ? (
            <Text className="font-label-md text-error mb-4 text-center">{error}</Text>
          ) : null}

          <Pressable
            onPress={handleSignUp}
            disabled={loading || !email.trim() || password.length < 6}
            className="w-full py-4 bg-primary rounded-full items-center active:scale-95 disabled:opacity-50"
          >
            <Text className="text-on-primary font-label-md">
              {loading ? t("auth.creatingAccount") : t("auth.createAccountButton")}
            </Text>
          </Pressable>

          <View className="flex-row justify-center mt-6">
            <Text className="font-body-md text-on-surface-variant">
              {t("auth.alreadyHaveAccount")}{" "}
            </Text>
            <Pressable onPress={() => router.push("/sign-in" as never)}>
              <Text className="font-label-md text-primary">{t("auth.signIn")}</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <Toast message={toast.message} icon={toast.icon} onDismiss={toast.dismiss} />
    </View>
  );
}
