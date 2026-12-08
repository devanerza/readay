import React, { useState } from "react";
import { View, Text, ScrollView, Pressable, TextInput, Modal, FlatList, RefreshControl } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../stores/auth-store";
import { getScheduleBlocks, createScheduleBlock, updateScheduleBlock, deleteScheduleBlock, type ScheduleBlockWithBook } from "../lib/schedule-blocks";
import { getQueueItems } from "../lib/queue-items";
import { toCoverThumbUrl } from "../lib/open-library";
import { usePreferencesStore } from "../stores/preferences-store";
import { ensureNotificationPermission, hasNotificationPermission, syncBlockReminders } from "../lib/session-notifications";
import { usePullRefresh, REFRESH_TINT, REFRESH_COLORS } from "../lib/use-pull-refresh";
import { useToast } from "../lib/use-toast";
import Icon from "../components/Icon";
import Toast from "../components/Toast";
import QueryError from "../components/QueryError";
import ConfirmModal from "../components/ConfirmModal";
import { ScheduleSkeleton } from "../components/SkeletonScreens";
import { Colors } from "../constants/colors";
import { t, tDynamic } from "../i18n";

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const FULL_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

type FormState = {
  day_of_week: number;
  start_hour: string;
  start_minute: string;
  duration_minutes: string;
  label: string;
  book_id: string | null;
};

const emptyForm: FormState = {
  day_of_week: new Date().getDay(),
  start_hour: "19",
  start_minute: "00",
  duration_minutes: "20",
  label: t("schedule.defaultLabel"),
  book_id: null,
};

function formatTime(h: string, m: string) {
  return `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
}

function parseDuration(start: string, end: string): number {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  let diff = (eh * 60 + em) - (sh * 60 + sm);
  if (diff <= 0) diff += 24 * 60;
  return diff;
}

export default function Schedule() {
  const router = useRouter();
  const session = useAuthStore((s) => s.session);
  const userId = session?.user.id;
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [showBookPicker, setShowBookPicker] = useState(false);
  const toast = useToast();
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; label: string } | null>(null);

  const { data: blocks, isLoading, isError: blocksIsError, error: blocksError, refetch: refetchBlocks, isRefetching: refetchingBlocks } = useQuery({
    queryKey: ["schedule-blocks", userId],
    queryFn: () => getScheduleBlocks(userId!),
    enabled: !!userId,
  });

  const { refreshing: isRefreshing, onRefresh } = usePullRefresh([refetchBlocks], refetchingBlocks);

  const { data: queueItems = [], isError: queueIsError, error: queueError, refetch: refetchQueue } = useQuery({
    queryKey: ["queue-all", userId],
    queryFn: () => getQueueItems(userId!),
    enabled: !!userId && showBookPicker,
  });

  const hasQueryError = blocksIsError || queueIsError;

  const handleRetry = () => {
    if (blocksError) refetchBlocks();
    if (queueError) refetchQueue();
  };

  const selectedBook = queueItems.find((q) => q.book_id === form.book_id)?.books ?? null;

  const remindersEnabled = usePreferencesStore((s) => s.remindersEnabled);

  const resyncReminders = async () => {
    if (!userId || !remindersEnabled) return;
    try {
      if (await hasNotificationPermission()) {
        await syncBlockReminders(await getScheduleBlocks(userId));
      } else {
        await ensureNotificationPermission();
      }
    } catch {}
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editingId) {
        await updateScheduleBlock(editingId, {
          day_of_week: form.day_of_week,
          start_time: formatTime(form.start_hour, form.start_minute),
          duration_minutes: parseInt(form.duration_minutes, 10),
          label: form.label,
          book_id: form.book_id,
        });
      } else {
        await createScheduleBlock({
          user_id: userId!,
          day_of_week: form.day_of_week,
          start_time: formatTime(form.start_hour, form.start_minute),
          duration_minutes: parseInt(form.duration_minutes, 10),
          label: form.label,
          book_id: form.book_id,
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["schedule-blocks", userId] });
      resetForm();
      resyncReminders();
    },
    onError: (e) => toast.showError(t("schedule.saveError", { message: e instanceof Error ? e.message : String(e) })),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteScheduleBlock(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["schedule-blocks", userId] });
      resyncReminders();
    },
    onError: (e) => toast.showError(t("schedule.deleteError", { message: e instanceof Error ? e.message : String(e) })),
  });

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
    setShowBookPicker(false);
  };

  const editBlock = (block: ScheduleBlockWithBook) => {
    setForm({
      day_of_week: block.day_of_week,
      start_hour: block.start_time.slice(0, 2),
      start_minute: block.start_time.slice(3, 5),
      duration_minutes: String(parseDuration(block.start_time, block.end_time)),
      label: block.label,
      book_id: block.book_id,
    });
    setEditingId(block.id);
    setShowForm(true);
  };

  const today = new Date().getDay();
  const todayBlocks = blocks?.filter((b) => b.day_of_week === today) ?? [];
  const allBlocks = blocks?.slice().sort((a, b) => a.day_of_week - b.day_of_week) ?? [];

  if (isLoading) return <ScheduleSkeleton />;

  return (
    <View className="flex-1 bg-surface">
      <SafeAreaView edges={["top"]} className="flex-1">
        <View className="w-full flex-row justify-between items-center px-margin-page py-4">
          <View className="flex-row items-center gap-4">
            <Pressable onPress={() => router.back()} className="p-2 -ml-2 active:bg-surface-container rounded-full">
              <Icon name="arrow_back" color={Colors.primary} />
            </Pressable>
            <Text className="font-display text-headline-md text-primary ml-2">{t("schedule.title")}</Text>
          </View>
          <Pressable
            onPress={() => { resetForm(); setShowForm(true); }}
            className="w-10 h-10 bg-primary rounded-full items-center justify-center active:scale-90"
          >
            <Icon name="add" size={20} color={Colors.onPrimary} />
          </Pressable>
        </View>

        {hasQueryError ? (
          <QueryError onRetry={handleRetry} />
        ) : (
        <ScrollView
          className="flex-1 px-margin-page"
          contentContainerStyle={{ paddingBottom: 120, gap: 32 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={REFRESH_TINT} colors={REFRESH_COLORS} />
          }
        >
          {/* Today's Blocks */}
          <View className="gap-4 mt-2">
            <Text className="font-display text-title-lg text-on-surface">{t("schedule.today")}</Text>
            {todayBlocks.length > 0 ? todayBlocks.map((block) => (
              <BlockCard key={block.id} block={block} onEdit={() => editBlock(block)} onDelete={() => setDeleteTarget({ id: block.id, label: block.label })} />
            )) : (
              <View className="bg-surface-container-low rounded-2xl p-6 items-center gap-3">
                <Icon name="schedule" size={32} color={Colors.outline} />
                <Text className="font-body-md text-on-surface-variant text-center">{t("schedule.todayEmpty")}</Text>
                <Pressable onPress={() => { resetForm(); setShowForm(true); }} className="mt-2">
                  <Text className="text-primary font-label-md">{t("schedule.addBlockLink")}</Text>
                </Pressable>
              </View>
            )}
          </View>

          {/* All Blocks */}
          <View className="gap-4">
            <View className="flex-row justify-between items-center">
              <Text className="font-display text-title-lg text-on-surface">{t("schedule.allBlocks")}</Text>
              <Pressable onPress={() => { resetForm(); setShowForm(true); }}>
                <Text className="text-primary font-label-md">{t("schedule.addShort")}</Text>
              </Pressable>
            </View>
            {allBlocks.length > 0 ? (
              <View className="gap-3">
                {allBlocks.map((block) => (
                  <BlockCard key={block.id} block={block} onEdit={() => editBlock(block)} onDelete={() => setDeleteTarget({ id: block.id, label: block.label })} />
                ))}
              </View>
            ) : (
              <View className="bg-surface-container-low rounded-2xl p-6 items-center gap-3">
                <Icon name="schedule" size={32} color={Colors.outline} />
                <Text className="font-body-md text-on-surface-variant text-center">{t("schedule.allEmpty")}</Text>
                <Pressable onPress={() => { resetForm(); setShowForm(true); }} className="mt-2">
                  <Text className="text-primary font-label-md">{t("schedule.addFirstBlock")}</Text>
                </Pressable>
              </View>
            )}
          </View>

          {/* Add/Edit Form */}
          {showForm && (
            <View className="bg-surface-container-low rounded-2xl p-6 gap-6">
              <View className="flex-row justify-between items-center">
                <Text className="font-title-lg text-on-surface">{editingId ? t("schedule.editBlock") : t("schedule.newBlock")}</Text>
                <Pressable onPress={resetForm} className="p-1">
                  <Icon name="close" size={20} color={Colors.onSurfaceVariant} />
                </Pressable>
              </View>

              {/* Label */}
              <View className="gap-2">
                <Text className="font-label-md text-on-surface-variant">{t("schedule.label")}</Text>
                <View className="bg-surface rounded-xl px-4 py-3">
                  <TextInput
                    className="font-body-md text-on-surface"
                    value={form.label}
                    onChangeText={(v) => setForm((f) => ({ ...f, label: v }))}
                    placeholder={t("schedule.labelPlaceholder")}
                    placeholderTextColor={Colors.outline}
                  />
                </View>
              </View>

              {/* Book (optional) */}
              <View className="gap-2">
                <Text className="font-label-md text-on-surface-variant">{t("schedule.bookOptional")}</Text>
                {selectedBook ? (
                  <View className="flex-row items-center gap-3 bg-surface rounded-xl px-4 py-3">
                    <View className="w-10 h-14 rounded overflow-hidden bg-surface-variant">
                      {selectedBook.cover_url ? (
                        <Image source={{ uri: toCoverThumbUrl(selectedBook.cover_url) }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
                      ) : (
                        <View className="flex-1 items-center justify-center">
                          <Text className="text-outline text-xs">{selectedBook.title?.[0] ?? "?"}</Text>
                        </View>
                      )}
                    </View>
                    <View className="flex-1">
                      <Text className="font-label-md text-on-surface" numberOfLines={1}>{selectedBook.title}</Text>
                      {selectedBook.author ? (
                        <Text className="text-caption text-on-surface-variant" numberOfLines={1}>{selectedBook.author}</Text>
                      ) : null}
                    </View>
                    <Pressable onPress={() => setForm((f) => ({ ...f, book_id: null }))} className="p-1">
                      <Icon name="close" size={16} color={Colors.outline} />
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    onPress={() => setShowBookPicker(true)}
                    className="bg-surface rounded-xl px-4 py-3.5 flex-row items-center gap-3 active:bg-surface-variant"
                  >
                    <Icon name="book_2" size={20} color={Colors.outline} />
                    <Text className="font-body-md text-on-surface-variant">{t("schedule.pickFromQueue")}</Text>
                  </Pressable>
                )}
              </View>

              {/* Day */}
              <View className="gap-2">
                <Text className="font-label-md text-on-surface-variant">{t("schedule.day")}</Text>
                <View className="flex-row flex-wrap gap-2">
                  {DAY_NAMES.map((name, i) => (
                    <Pressable
                      key={name}
                      onPress={() => setForm((f) => ({ ...f, day_of_week: i }))}
                      className={`px-4 py-2 rounded-full ${form.day_of_week === i ? "bg-primary" : "bg-surface-variant"}`}
                    >
                      <Text className={`font-label-md ${form.day_of_week === i ? "text-on-primary" : "text-on-surface-variant"}`}>
                        {tDynamic("common.day." + name)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* Start Time */}
              <View className="gap-2">
                <Text className="font-label-md text-on-surface-variant">{t("schedule.startTime")}</Text>
                <View className="flex-row gap-3">
                  <View className="flex-1 bg-surface rounded-xl px-4 py-3">
                    <TextInput
                      className="font-body-md text-on-surface"
                      value={form.start_hour}
                      onChangeText={(v) => setForm((f) => ({ ...f, start_hour: v.replace(/\D/g, "").slice(0, 2) }))}
                      placeholder={t("schedule.hourPlaceholder")}
                      placeholderTextColor={Colors.outline}
                      keyboardType="number-pad"
                      maxLength={2}
                    />
                  </View>
                  <Text className="font-body-md text-on-surface-variant self-center">:</Text>
                  <View className="flex-1 bg-surface rounded-xl px-4 py-3">
                    <TextInput
                      className="font-body-md text-on-surface"
                      value={form.start_minute}
                      onChangeText={(v) => setForm((f) => ({ ...f, start_minute: v.replace(/\D/g, "").slice(0, 2) }))}
                      placeholder={t("schedule.minutePlaceholder")}
                      placeholderTextColor={Colors.outline}
                      keyboardType="number-pad"
                      maxLength={2}
                    />
                  </View>
                </View>
              </View>

              {/* Duration */}
              <View className="gap-2">
                <Text className="font-label-md text-on-surface-variant">{t("schedule.duration")}</Text>
                <View className="bg-surface rounded-xl px-4 py-3">
                  <TextInput
                    className="font-body-md text-on-surface"
                    value={form.duration_minutes}
                    onChangeText={(v) => setForm((f) => ({ ...f, duration_minutes: v.replace(/\D/g, "").slice(0, 3) }))}
                    placeholder={t("schedule.durationPlaceholder")}
                    placeholderTextColor={Colors.outline}
                    keyboardType="number-pad"
                  />
                </View>
              </View>

              <Pressable
                onPress={() => saveMutation.mutate()}
                disabled={saveMutation.isPending}
                className="w-full py-4 bg-primary rounded-full items-center active:scale-95 disabled:opacity-50"
              >
                <Text className="text-on-primary font-label-md">
                  {saveMutation.isPending ? t("common.saving") : editingId ? t("schedule.saveChanges") : t("schedule.addBlock")}
                </Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
        )}

        {/* Book Picker Modal */}
        <Modal visible={showBookPicker} animationType="slide" transparent>
          <View className="flex-1 bg-black/40">
            <View className="flex-1 mt-24 bg-surface rounded-t-3xl">
              <View className="flex-row justify-between items-center px-6 py-4 border-b border-surface-variant/30">
                <Text className="font-display text-title-lg text-on-surface">{t("schedule.pickBook")}</Text>
                <Pressable onPress={() => setShowBookPicker(false)} className="p-1">
                  <Icon name="close" size={20} color={Colors.onSurfaceVariant} />
                </Pressable>
              </View>
              <FlatList
                data={queueItems.filter((q) => q.books)}
                keyExtractor={(item) => item.id}
                contentContainerStyle={{ padding: 16, gap: 8 }}
                renderItem={({ item }) => (
                  <Pressable
                    onPress={() => {
                      setForm((f) => ({ ...f, book_id: item.book_id }));
                      setShowBookPicker(false);
                    }}
                    className="flex-row items-center gap-3 p-3 rounded-xl active:bg-surface-variant"
                  >
                    <View className="w-12 h-16 rounded overflow-hidden bg-surface-variant">
                      {item.books?.cover_url ? (
                        <Image source={{ uri: toCoverThumbUrl(item.books.cover_url) }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
                      ) : (
                        <View className="flex-1 items-center justify-center">
                          <Text className="text-outline text-xs">{item.books?.title?.[0] ?? "?"}</Text>
                        </View>
                      )}
                    </View>
                    <View className="flex-1">
                      <Text className="font-label-md text-on-surface" numberOfLines={1}>{item.books?.title ?? t("common.unknown")}</Text>
                      {item.books?.author ? (
                        <Text className="text-caption text-on-surface-variant">{item.books.author}</Text>
                      ) : null}
                      <Text className="text-caption text-primary mt-0.5 capitalize">{item.status.replace(/_/g, " ")}</Text>
                    </View>
                  </Pressable>
                )}
                ListEmptyComponent={
                  <View className="items-center py-12 gap-3">
                    <Icon name="book_2" size={32} color={Colors.outline} />
                    <Text className="font-body-md text-on-surface-variant text-center">{t("schedule.queueEmpty")}</Text>
                  </View>
                }
              />
            </View>
          </View>
        </Modal>
      </SafeAreaView>

      <ConfirmModal
        visible={!!deleteTarget}
        title={t("schedule.deleteBlockTitle")}
        message={t("schedule.deleteConfirm", { label: deleteTarget?.label ?? t("schedule.thisBlock") })}
        confirmLabel={t("common.delete")}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />

      <Toast message={toast.message} icon={toast.icon} onDismiss={toast.dismiss} />
    </View>
  );
}

function BlockCard({ block, onEdit, onDelete }: { block: ScheduleBlockWithBook; onEdit: () => void; onDelete: () => void }) {
  const [sh, sm] = block.start_time.split(":").map(Number);
  const [eh, em] = block.end_time.split(":").map(Number);
  let duration = (eh * 60 + em) - (sh * 60 + sm);
  if (duration <= 0) duration += 24 * 60;
  const hour = new Date().getHours();
  const isUpcoming = sh > hour || (sh === hour && sm > new Date().getMinutes());

  return (
    <View className="bg-surface-container-low rounded-2xl p-5 flex-row items-center gap-4 border border-surface-variant/20">
      {block.books?.cover_url ? (
        <View className="w-12 h-16 rounded-lg overflow-hidden bg-surface-variant shrink-0">
          <Image source={{ uri: toCoverThumbUrl(block.books.cover_url) }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
        </View>
      ) : (
        <View className={`w-12 h-12 rounded-xl items-center justify-center shrink-0 ${isUpcoming ? "bg-primary/10" : "bg-surface-variant"}`}>
          <Icon name="schedule" size={24} color={isUpcoming ? Colors.primary : Colors.outline} />
        </View>
      )}
      <View className="flex-1 gap-0.5">
        <Text className="font-title-lg text-on-surface">{block.label}</Text>
        {block.books ? (
          <Text className="text-caption text-primary" numberOfLines={1}>{block.books.title}</Text>
        ) : null}
        <Text className="text-caption text-on-surface-variant">
          {t("schedule.blockTime", {
            day: tDynamic("common.day.full." + FULL_DAYS[block.day_of_week]),
            start: block.start_time.slice(0, 5),
            end: block.end_time.slice(0, 5),
            duration,
          })}
        </Text>
      </View>
      <View className="flex-row gap-2">
        <Pressable onPress={onEdit} className="p-2 active:bg-surface-variant rounded-full">
          <Icon name="edit" size={18} color={Colors.onSurfaceVariant} />
        </Pressable>
        <Pressable onPress={onDelete} className="p-2 active:bg-surface-variant rounded-full">
          <Icon name="delete" size={18} color={Colors.error} />
        </Pressable>
      </View>
    </View>
  );
}
