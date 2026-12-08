import React, { useState } from "react";
import { View, Text, ScrollView, Pressable, RefreshControl, TextInput } from "react-native";
import { Image } from "expo-image";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../../stores/auth-store";
import { getQueueItems, updateQueueItemStatus, deleteQueueItem } from "../../lib/queue-items";
import { getProfile } from "../../lib/profiles";
import { reRankQueue } from "../../lib/queue-ranking";
import { getTasteProfile } from "../../lib/taste-profile";
import { toCoverThumbUrl } from "../../lib/open-library";
import { prefetchCovers } from "../../lib/cover-prefetch";
import { usePullRefresh, REFRESH_TINT, REFRESH_COLORS } from "../../lib/use-pull-refresh";
import { useToast } from "../../lib/use-toast";
import TopAppBar from "../../components/TopAppBar";
import TabSwitcher from "../../components/TabSwitcher";
import EmptyState from "../../components/EmptyState";
import { LibrarySkeleton } from "../../components/SkeletonScreens";
import ConfirmModal from "../../components/ConfirmModal";
import QueryError from "../../components/QueryError";
import ProgressBar from "../../components/ProgressBar";
import Toast from "../../components/Toast";
import Icon from "../../components/Icon";
import { Colors } from "../../constants/colors";
import { t, tDynamic } from "../../i18n";

const TABS = [
  { key: "all" },
  { key: "want_to_read" },
  { key: "reading" },
  { key: "finished" },
] as const;

type TabKey = typeof TABS[number]["key"];

export default function Library() {
  const router = useRouter();
  const session = useAuthStore((s) => s.session);
  const userId = session?.user.id;
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const [removeTarget, setRemoveTarget] = useState<{ id: string; title: string } | null>(null);
  const [menuTarget, setMenuTarget] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const searchInputRef = React.useRef<TextInput>(null);
  const toast = useToast();

  const { data: items, isLoading, refetch, isRefetching, isError: itemsIsError, error: itemsError } = useQuery({
    queryKey: ["queue-items", userId, activeTab],
    queryFn: () => getQueueItems(userId!, activeTab === "all" ? undefined : activeTab),
    enabled: !!userId,
  });

  const { data: profile, refetch: refetchProfile, isError: profileIsError, error: profileError } = useQuery({
    queryKey: ["profile", userId],
    queryFn: () => getProfile(userId!),
    enabled: !!userId,
  });

  const genreWeights = React.useMemo(() => profile?.genre_weights ?? {}, [profile]);
  const genreSignature = React.useMemo(
    () => Object.entries(genreWeights).sort(([a], [b]) => a.localeCompare(b)).map(([g, w]) => `${g}:${w}`).join("|"),
    [genreWeights],
  );
  const { data: tasteProfile, refetch: refetchTaste } = useQuery({
    queryKey: ["taste-profile", userId, genreSignature],
    queryFn: () => getTasteProfile(userId!, genreWeights),
    enabled: !!userId && profile !== undefined,
  });

  const { refreshing: isRefreshing, onRefresh } = usePullRefresh([refetch, refetchTaste], isRefetching);

  const hasQueryError = itemsIsError || profileIsError;

  const retryFailedQueries = () => {
    if (itemsError) refetch();
    if (profileError) refetchProfile();
  };

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'reading' | 'finished' | 'want_to_read' }) =>
      updateQueueItemStatus(id, status),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["queue-items", userId] });
      queryClient.invalidateQueries({ queryKey: ["all-reading", userId] });
      if (variables.status === 'reading') {
        const item = filteredItems.find((i) => i.id === variables.id);
        if (item) router.push(`/reading-session?book_id=${item.book_id}`);
      }
    },
    onError: () => toast.showError(t('library.error.updateStatus')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteQueueItem(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["queue-items", userId] });
      queryClient.invalidateQueries({ queryKey: ["all-reading", userId] });
    },
    onError: () => toast.showError(t('library.error.removeBook')),
  });

  // Apply genre-weighted ranking to want_to_read items
  const rawItems = items ?? [];
  const rankedItems =
    activeTab === "want_to_read" && profile?.genre_weights
      ? reRankQueue(rawItems, profile.genre_weights)
      : rawItems;

  const trimmedQuery = query.trim().toLowerCase();
  const filteredItems = trimmedQuery
    ? rankedItems.filter((item) => {
        const title = item.books?.title?.toLowerCase() ?? "";
        const author = item.books?.author?.toLowerCase() ?? "";
        return title.includes(trimmedQuery) || author.includes(trimmedQuery);
      })
    : rankedItems;

  const getNextStatus = (current: string): { status: 'reading' | 'finished' | 'want_to_read'; label: string } | null => {
    if (current === "want_to_read") return { status: "reading", label: t('sessionTracker.start') };
    if (current === "reading") return { status: "finished", label: t('library.action.markFinished') };
    if (current === "finished") return { status: "want_to_read", label: t('library.action.moveToWantToRead') };
    return null;
  };

  if (isLoading) return <LibrarySkeleton />;

  return (
    <View className="flex-1 bg-surface">
      <SafeAreaView edges={["top"]} className="flex-1">
        <TopAppBar
          title={t('library.title')}
          rightSlot={
            <Pressable onPress={() => router.push("/profile" as never)} className="w-9 h-9 rounded-full bg-primary items-center justify-center active:opacity-80">
              <Text className="font-display text-sm text-on-primary">
                {(profile?.display_name ?? t('library.avatarFallback'))[0].toUpperCase()}
              </Text>
            </Pressable>
          }
        />

        {hasQueryError ? (
          <QueryError onRetry={retryFailedQueries} />
        ) : (
        <>
        <TabSwitcher
          tabs={TABS.map((tab) => ({ key: tab.key, label: tDynamic(`library.status.${tab.key}`) }))}
          activeKey={activeTab}
          onSelect={(key) => setActiveTab(key as TabKey)}
        />

        <ScrollView
          className="flex-1 px-margin-page"
          contentContainerStyle={{ paddingBottom: 120, gap: 16 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={REFRESH_TINT} colors={REFRESH_COLORS} />
          }
        >
          {filteredItems.length > 0 ? filteredItems.map((item) => {
            const next = getNextStatus(item.status);
            return (
              <View
                key={item.id}
                className="bg-primary rounded-2xl overflow-hidden border border-surface-variant/20"
              >
                <View className="flex-row p-4 gap-4">
                  {/* Book Cover */}
                  <Pressable
                    onPress={() => { prefetchCovers([item.books?.cover_url]); router.push(`/book-detail?book_id=${item.book_id}`); }}
                    className="w-24 shrink-0"
                  >
                    <View className="aspect-[2/3] rounded-lg overflow-hidden bg-surface-variant">
                      {item.books?.cover_url ? (
                        <Image source={{ uri: toCoverThumbUrl(item.books.cover_url) }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
                      ) : (
                        <View className="flex-1 items-center justify-center">
                          <Text className="text-surface-variant font-display text-headline-md">
                            {item.books?.title?.[0] ?? "?"}
                          </Text>
                        </View>
                      )}
                    </View>
                  </Pressable>

                  {/* Info + Actions */}
                  <View className="flex-1 gap-1 justify-between">
                    <View>
                      <Text className="font-title-lg text-surface" numberOfLines={2}>
                        {item.books?.title ?? t('common.unknown')}
                      </Text>
                      <Text className="text-caption text-surface-variant italic">
                        {item.books?.author ?? ""}
                      </Text>
                      {item.reason_text ? (
                        <Text className="text-caption text-surface mt-1" numberOfLines={2}>
                          {item.reason_text}
                        </Text>
                      ) : null}
                      {item.status === "reading" && item.books?.page_count ? (
                        <View className="mt-1">
                          <ProgressBar
                            progress={item.books.page_count > 0 ? (item.current_page / item.books.page_count) * 100 : 0}
                          />
                        </View>
                      ) : null}
                      {item.status === "finished" ? (
                        <View className="mt-1">
                          <Text className="text-caption text-primary font-label-md">✓ {t('library.status.finished')}</Text>
                        </View>
                      ) : null}
                    </View>

                    {/* Actions */}
                    <View className="flex-row gap-2 mt-2">
                      {item.status === "reading" ? (
                        <Pressable
                          onPress={() => router.push(`/reading-session?book_id=${item.book_id}`)}
                          className="flex-1 py-2 bg-surface rounded-full active:opacity-80 items-center"
                        >
                          <Text className="text-primary font-label-md text-xs">{t('library.action.resume')}</Text>
                        </Pressable>
                      ) : next ? (
                        <Pressable
                          onPress={() => statusMutation.mutate({ id: item.id, status: next.status })}
                          className="flex-1 py-2 bg-surface rounded-full active:opacity-80 items-center"
                        >
                          <Text className="text-primary font-label-md text-xs">{next.label}</Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        onPress={() => setMenuTarget(menuTarget === item.id ? null : item.id)}
                        className="w-8 h-8 rounded-full bg-surface items-center justify-center active:opacity-80"
                      >
                        <Icon name="more_vert" size={16} color={Colors.primary} />
                      </Pressable>
                    </View>
                  </View>
                </View>

                {/* Dropdown Menu */}
                {menuTarget === item.id && (
                  <View className="absolute top-14 right-4 z-50 bg-surface rounded-xl shadow-lg overflow-hidden border border-surface-variant/20" style={{ elevation: 8 }}>
                    {item.status !== "finished" && (
                      <Pressable
                        onPress={() => {
                          setMenuTarget(null);
                          statusMutation.mutate({ id: item.id, status: "finished" });
                        }}
                        className="flex-row items-center gap-3 px-4 py-3 active:bg-surface-variant"
                      >
                        <Icon name="check_circle" size={18} color={Colors.primary} />
                        <Text className="font-body-md text-on-surface text-sm">{t('library.action.markAsRead')}</Text>
                      </Pressable>
                    )}
                    <Pressable
                      onPress={() => {
                        setMenuTarget(null);
                        setRemoveTarget({ id: item.id, title: item.books?.title ?? t('library.fallback.thisBook') });
                      }}
                      className="flex-row items-center gap-3 px-4 py-3 active:bg-surface-variant"
                    >
                      <Icon name="delete" size={18} color={Colors.error} />
                      <Text className="font-body-md text-error text-sm">{t('library.action.remove')}</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            );
          }) : (
            <EmptyState
              icon={activeTab === "all" ? "auto_stories" : activeTab === "want_to_read" ? "auto_stories" : activeTab === "reading" ? "auto_awesome_motion" : "check"}
              title={tDynamic(`library.empty.${activeTab}.title`)}
              subtitle={tDynamic(`library.empty.${activeTab}.subtitle`)}
              cta={t('library.empty.cta')}
              onCta={() => router.push("/browse-books" as never)}
            />
          )}
        </ScrollView>
        </>
        )}
      </SafeAreaView>

      {/* Menu backdrop */}
      {menuTarget && (
        <Pressable
          className="absolute inset-0 z-40"
          onPress={() => setMenuTarget(null)}
        />
      )}

      <ConfirmModal
        visible={!!removeTarget}
        title={t('library.confirmRemove.title')}
        message={t('library.confirmRemove.message', { title: removeTarget?.title ?? t('library.fallback.thisBook') })}
        confirmLabel={t('library.action.remove')}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) deleteMutation.mutate(removeTarget.id);
          setRemoveTarget(null);
        }}
      />

      <Toast message={toast.message} icon={toast.icon} onDismiss={toast.dismiss} />
    </View>
  );
}
