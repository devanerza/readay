import React, { useState } from "react";
import { View, Text, ScrollView, Pressable, Alert } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { Image } from "expo-image";
import { useAuthStore } from "../stores/auth-store";
import { usePreferencesStore } from "../stores/preferences-store";
import { getProfile, uploadAvatar } from "../lib/profiles";
import { supabase } from "../lib/supabase";
import { getScheduleBlocks } from "../lib/schedule-blocks";
import {
  ensureNotificationPermission,
  syncBlockReminders,
  cancelAllReminders,
} from "../lib/session-notifications";
import TopAppBar from "../components/TopAppBar";
import ConfirmModal from "../components/ConfirmModal";
import QueryError from "../components/QueryError";
import Toast from "../components/Toast";
import Icon, { type IconName } from "../components/Icon";
import { useToast } from "../lib/use-toast";
import { Colors } from "../constants/colors";
import { t, tDynamic } from "../i18n";

const PREFERENCE_ROWS: { key: string; icon: IconName; label: string }[] = [
  { key: "reminders", icon: "schedule", label: "settings.scheduleReminders" },
];

export default function Settings() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useAuthStore((s) => s.session);
  const userId = session?.user.id;
  const toast = useToast();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const {
    data: profile,
    isError: profileError,
    error: profileErrorObj,
    refetch: refetchProfile,
  } = useQuery({
    queryKey: ["profile", userId],
    queryFn: () => getProfile(userId!),
    enabled: !!userId,
  });

  const handlePickAvatar = async () => {
    if (!userId || uploadingAvatar) return;
    try {
      const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!granted) {
        Alert.alert(
          "Permission needed",
          "Allow photo access to choose a profile picture."
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (result.canceled || !result.assets?.[0]?.uri) return;

      setUploadingAvatar(true);
      const publicUrl = await uploadAvatar(userId, result.assets[0].uri);
      if (!publicUrl) {
        Alert.alert("Upload failed", "Couldn't update your profile picture.");
        return;
      }
      await refetchProfile();
    } catch {
      Alert.alert("Upload failed", "Couldn't update your profile picture.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const remindersEnabled = usePreferencesStore((s) => s.remindersEnabled);
  const setRemindersEnabled = usePreferencesStore((s) => s.setRemindersEnabled);

  const handleToggleReminders = async () => {
    const next = !remindersEnabled;
    setRemindersEnabled(next);
    try {
      if (!next) {
        await cancelAllReminders();
        return;
      }
      if (!userId) return;
      if (await ensureNotificationPermission()) {
        await syncBlockReminders(await getScheduleBlocks(userId));
      }
    } catch (err) {
      setRemindersEnabled(!next);
      toast.showError(err instanceof Error ? err.message : t("common.error"));
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await cancelAllReminders();
      await supabase.auth.signOut();
    } catch (err) {
      toast.showError(err instanceof Error ? err.message : t("common.error"));
      setSigningOut(false);
      return;
    }
    queryClient.clear();
    setConfirmSignOut(false);
    router.replace("/auth" as never);
  };

  const preferenceValues: Record<string, string> = {
    reminders: remindersEnabled ? t("common.on") : t("common.off"),
  };

  return (
    <View className="flex-1 bg-surface">
      <SafeAreaView edges={["top"]} className="flex-1">
        <TopAppBar title={t("profile.title")} onBack={() => router.back()} />

        {profileError ? (
          <QueryError message={profileErrorObj?.message} onRetry={() => void refetchProfile()} />
        ) : (
        <ScrollView
          className="flex-1 px-margin-page"
          contentContainerStyle={{ paddingBottom: 120, gap: 32 }}
          showsVerticalScrollIndicator={false}
        >
          {/* Account */}
          <View className="flex-row items-center gap-4 bg-surface-container-low rounded-2xl p-5">
            <Pressable
              onPress={handlePickAvatar}
              disabled={uploadingAvatar}
              accessibilityRole="button"
              accessibilityLabel="Change profile picture"
              className="w-14 h-14 rounded-full bg-primary items-center justify-center overflow-hidden"
              style={uploadingAvatar ? { opacity: 0.6 } : undefined}
            >
              {profile?.avatar_url ? (
                <Image
                  source={{ uri: profile.avatar_url }}
                  style={{ width: "100%", height: "100%" }}
                  contentFit="cover"
                />
              ) : (
                <Text className="font-display text-xl text-on-primary">
                  {(profile?.display_name ?? "R")[0].toUpperCase()}
                </Text>
              )}
            </Pressable>
            <View className="flex-1 gap-0.5">
              <Text className="font-title-lg text-on-surface">{profile?.display_name ?? "Reader"}</Text>
              <Text className="font-body-md text-on-surface-variant" numberOfLines={1}>
                {session?.user.email}
              </Text>
            </View>
          </View>

          {/* Preferences */}
          <View className="gap-2">
            <Text className="font-label-md text-on-surface-variant uppercase tracking-wider px-1">{t("settings.preferences")}</Text>
            <View className="bg-surface-container-low rounded-2xl overflow-hidden">
              {PREFERENCE_ROWS.map((row) => (
                <Pressable
                  key={row.key}
                  onPress={handleToggleReminders}
                  className="flex-row items-center justify-between px-5 py-4"
                >
                  <View className="flex-row items-center gap-3">
                    <Icon name={row.icon} size={20} color={Colors.primary} />
                    <Text className="font-body-lg text-on-surface">{tDynamic(row.label)}</Text>
                  </View>
                  <View className="flex-row items-center gap-1">
                    <Text className="font-label-md text-on-surface-variant">{preferenceValues[row.key]}</Text>
                    <Icon name="chevron_right" size={18} color={Colors.outline} />
                  </View>
                </Pressable>
              ))}
            </View>
          </View>

          {/* About */}
          <View className="gap-2">
            <Text className="font-label-md text-on-surface-variant uppercase tracking-wider px-1">{t("settings.about")}</Text>
            <View className="flex-row items-center justify-between px-5 py-4 bg-surface-container-low rounded-2xl">
              <View className="flex-row items-center gap-3">
                <Icon name="info" size={20} color={Colors.primary} />
                <Text className="font-body-lg text-on-surface">{t("settings.version")}</Text>
              </View>
              <Text className="font-label-md text-on-surface-variant">1.0.0</Text>
            </View>
          </View>

          {/* Sign out */}
          <Pressable
            onPress={() => setConfirmSignOut(true)}
            disabled={signingOut}
            className="flex-row items-center justify-center gap-2 py-4 rounded-full bg-error/10 active:bg-error/20"
          >
            <Icon name="logout" size={20} color={Colors.error} />
            <Text className="font-label-lg text-error">{signingOut ? t("settings.signingOut") : t("settings.signOut")}</Text>
          </Pressable>
        </ScrollView>
        )}
      </SafeAreaView>

      <Toast message={toast.message} icon={toast.icon} onDismiss={toast.dismiss} />

      <ConfirmModal
        visible={confirmSignOut}
        title={t("settings.signOutTitle")}
        message={t("settings.signOutMessage")}
        confirmLabel={t("settings.signOut")}
        icon="logout"
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={handleSignOut}
      />
    </View>
  );
}
