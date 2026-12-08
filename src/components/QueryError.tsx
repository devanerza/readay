import React from "react";
import { View, Text, Pressable } from "react-native";
import { t } from "../i18n";
import Icon from "./Icon";
import { Colors } from "../constants/colors";

// Shared failure state for TanStack Query reads. Retry is explicit so a failed
// fetch never looks like an empty collection.
export default function QueryError({
  message,
  onRetry,
}: {
  message?: string;
  onRetry: () => void;
}) {
  return (
    <View className="flex-1 items-center justify-center gap-4 px-margin-page py-16">
      <View className="w-14 h-14 rounded-full bg-error/10 items-center justify-center">
        <Icon name="error" size={26} color={Colors.error} />
      </View>
      <Text className="font-body-md text-on-surface-variant text-center">
        {message ?? t("common.error")}
      </Text>
      <Pressable
        onPress={onRetry}
        className="px-6 py-3 rounded-full bg-primary active:opacity-80"
      >
        <Text className="font-label-md text-on-primary">{t("common.retry")}</Text>
      </Pressable>
    </View>
  );
}
