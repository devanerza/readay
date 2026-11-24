import React from "react";
import { View, Text, ScrollView, Pressable, RefreshControl } from "react-native";
import { Image } from "expo-image";
import { useRouter, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../stores/auth-store";
import { getBook, getBookByOlId } from "../lib/books";
import { getBookDetails, buildCoverUrl, getWorkPageCount, getAuthorNames } from "../lib/open-library";
import { cacheBookFromDetail } from "../lib/book-service";
import { addToQueue, getCurrentPage, getQueueItemForBook } from "../lib/queue-items";
import { getReadingStats } from "../lib/reading-sessions";
import { supabase } from "../lib/supabase";
import { usePullRefresh, REFRESH_TINT, REFRESH_COLORS } from "../lib/use-pull-refresh";
import { useToast } from "../lib/use-toast";
import TopAppBar from "../components/TopAppBar";
import ProgressBar from "../components/ProgressBar";
import { BookDetailSkeleton } from "../components/SkeletonScreens";
import ConfirmModal from "../components/ConfirmModal";
import Toast from "../components/Toast";
import QueryError from "../components/QueryError";
import Icon from "../components/Icon";
import { Colors } from "../constants/colors";
import { t } from "../i18n";

export default function BookDetail() {
  const router = useRouter();
  const { book_id, open_library_id } = useLocalSearchParams<{ book_id?: string; open_library_id?: string }>();
  const session = useAuthStore((s) => s.session);
  const userId = session?.user.id;
  const queryClient = useQueryClient();
  const [adding, setAdding] = React.useState(false);
  const toast = useToast();
  const [confirmStart, setConfirmStart] = React.useState(false);

  const { data: localBook, isLoading: localLoading, isError: localIsError, error: localError, refetch: refetchLocalBook, isRefetching: refetchingLocalBook } = useQuery({
    queryKey: ["local-book", book_id || open_library_id],
    queryFn: () => book_id ? getBook(book_id) : getBookByOlId(open_library_id!),
    enabled: !!(book_id || open_library_id),
  });

  const olId = open_library_id || localBook?.open_library_id;

  const { data: detail, isLoading: olLoading, error: detailError, refetch: refetchDetail, isRefetching: refetchingDetail } = useQuery({
    queryKey: ["ol-detail", olId],
    queryFn: () => getBookDetails(olId!),
    enabled: !!olId,
  });

  const localBookId = book_id || localBook?.id;
  const cachedPageCount = localBook?.page_count ?? 0;

  const { data: olPageCount, error: pageCountError, refetch: refetchPageCount } = useQuery({
    queryKey: ["ol-page-count", olId],
    queryFn: () => getWorkPageCount(olId!),
    enabled: !!olId && cachedPageCount === 0,
  });

  const backfillPageCount = useMutation({
    mutationFn: async (count: number) => {
      await supabase.from('books').update({ page_count: count }).eq('id', localBook!.id);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["local-book"] }),
  });

  const hasBackfilledPages = React.useRef(false);

  React.useEffect(() => {
    if (olPageCount && localBook?.id && cachedPageCount === 0 && !hasBackfilledPages.current) {
      hasBackfilledPages.current = true;
      backfillPageCount.mutate(olPageCount);
    }
  }, [olPageCount, localBook?.id, cachedPageCount, backfillPageCount]);

  const pageCount = cachedPageCount || olPageCount || 0;

  const { data: olAuthor, error: authorError, refetch: refetchAuthor } = useQuery({
    queryKey: ["ol-author", olId],
    queryFn: async () => {
      const names = await getAuthorNames(detail?.authors);
      return names[0] ?? null;
    },
    enabled: !!olId && !!detail && !localBook?.author,
  });

  const backfillAuthor = useMutation({
    mutationFn: async (name: string) => {
      await supabase.from('books').update({ author: name }).eq('id', localBook!.id);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["local-book"] }),
  });

  const hasBackfilledAuthor = React.useRef(false);

  React.useEffect(() => {
    if (olAuthor && localBook?.id && !localBook.author && !hasBackfilledAuthor.current) {
      hasBackfilledAuthor.current = true;
      backfillAuthor.mutate(olAuthor);
    }
  }, [olAuthor, localBook?.id, localBook?.author, backfillAuthor]);

  const displayAuthor = localBook?.author ?? olAuthor ?? null;

  const { data: currentPage = 0, error: currentPageError, refetch: refetchCurrentPage, isRefetching: refetchingCurrentPage } = useQuery({
    queryKey: ["current-page", localBookId, userId],
    queryFn: () => getCurrentPage(localBookId!, userId!),
    enabled: !!localBookId && !!userId,
  });

  const { data: queueItem, error: queueError, refetch: refetchQueueItem, isRefetching: refetchingQueueItem } = useQuery({
    queryKey: ["queue-item", localBookId, userId],
    queryFn: () => getQueueItemForBook(localBookId!, userId!),
    enabled: !!localBookId && !!userId,
  });

  const { data: stats, error: statsError, refetch: refetchStats, isRefetching: refetchingStats } = useQuery({
    queryKey: ["reading-stats", userId],
    queryFn: () => getReadingStats(userId!),
    enabled: !!userId,
  });

  const handleRetry = () => {
    if (localError) refetchLocalBook();
    if (detailError) refetchDetail();
    if (pageCountError) refetchPageCount();
    if (authorError) refetchAuthor();
    if (currentPageError) refetchCurrentPage();
    if (queueError) refetchQueueItem();
    if (statsError) refetchStats();
  };

  const refreshing =
    refetchingLocalBook || refetchingDetail || refetchingCurrentPage || refetchingQueueItem || refetchingStats;

  const { refreshing: isRefreshing, onRefresh } = usePullRefresh(
    [refetchLocalBook, refetchDetail, refetchCurrentPage, refetchQueueItem, refetchStats],
    refreshing
  );

  const displayCover = detail?.covers?.[0] ? buildCoverUrl(detail.covers[0]) : null;
  const displayDescription = typeof detail?.description === "string" ? detail.description : detail?.description?.value ?? null;
  const genreTags = detail?.subjects?.slice(0, 3) ?? [];
  const progressPct = pageCount > 0 ? Math.min((currentPage / pageCount) * 100, 100) : 0;

  const handleAddToLibrary = async () => {
    if (!userId || !olId) return;
    setAdding(true);
    try {
      const bookId = await cacheBookFromDetail(olId);
      await addToQueue({ user_id: userId, book_id: bookId });
      queryClient.invalidateQueries({ queryKey: ["local-book", book_id || open_library_id] });
      queryClient.invalidateQueries({ queryKey: ["queue-item"] });
      toast.show(t('bookDetail.addedToLibrary'));
    } catch (e) {
      const msg = e instanceof Error ? e.message : typeof e === 'object' && e ? (e as any).message ?? JSON.stringify(e) : String(e);
      toast.showError(t('bookDetail.error.addFailed', { message: msg }));
    } finally {
      setAdding(false);
    }
  };

  const handleStartReading = () => {
    if (!localBookId) return;
    setConfirmStart(true);
  };

  if (olLoading || localLoading) return <BookDetailSkeleton />;

  return (
    <View className="flex-1 bg-surface">
      <SafeAreaView edges={["top"]} className="flex-1">
        <TopAppBar
          onBack={() => router.back()}
        />

        {localIsError ? (
          <QueryError onRetry={handleRetry} />
        ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: 120 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={REFRESH_TINT} colors={REFRESH_COLORS} />
          }
        >
          {/* Hero */}
          <View className="px-margin-page pt-4 items-center">
            <View className="w-full h-[440] aspect-[2/3] rounded-lg overflow-hidden bg-surface-variant">
              {displayCover ? (
                <Image source={{ uri: displayCover }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
              ) : (
                <View className="flex-1 items-center justify-center">
                  <Text className="text-outline font-display text-headline-xl">{detail?.title?.[0] ?? "?"}</Text>
                </View>
              )}
            </View>

            <Text className="font-display text-[26px] text-on-surface text-center pt-4">{detail?.title ?? t('bookDetail.unknownBook')}</Text>
            {displayAuthor ? (
              <Text className="font-body-md text-on-surface-variant italic mb-4">{displayAuthor}</Text>
            ) : null}

            <View className="items-center pt-1 w-full">
              {genreTags.length > 0 && (
                <View className="flex-row flex-wrap justify-center gap-2 mb-3">
                  {genreTags.map((tag) => (
                    <View key={tag} className="bg-tertiary-container/10 px-3 py-1 rounded-full">
                      <Text className="font-label text-sm text-on-tertiary-container">{tag}</Text>
                    </View>
                  ))}
                </View>
              )}

              {/* Stats */}
              <View className="flex-row gap-4 w-full mb-6">
                <View className="flex-1 bg-surface-container-low p-4 py-2 rounded-xl">
                  <Text className="text-caption text-outline uppercase tracking-wider mb-1">{t('bookDetail.stat.pages')}</Text>
                  <View className="flex-row items-center gap-2">
                    <Icon name="auto_stories" size={18} color={Colors.primary} />
                    <Text className="font-title-lg text-body-md text-primary">
                      {pageCount > 0 ? pageCount : "—"}
                    </Text>
                  </View>
                </View>
                <View className="flex-1 bg-surface-container-low p-4 py-2 rounded-xl">
                  <Text className="text-caption text-outline uppercase tracking-wider mb-1">{t('bookDetail.stat.released')}</Text>
                  <View className="flex-row items-center gap-2">
                    <Icon name="calendar_month" size={18} color={Colors.primary} />
                    <Text className="font-title-lg text-body-md text-primary">{detail?.first_publish_date ?? "—"}</Text>
                  </View>
                </View>
              </View>

              {/* CTA */}
              {queueItem ? (
                <Pressable
                  onPress={handleStartReading}
                  className="w-full py-4 bg-primary rounded-full items-center flex-row justify-center gap-2 active:scale-95"
                >
                  <Icon name="auto_stories" size={20} color={Colors.onPrimary} filled />
                  <Text className="text-white font-label-md">{t('sessionTracker.start')}</Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={handleAddToLibrary}
                  disabled={adding}
                  className="w-full py-4 bg-primary rounded-full items-center flex-row justify-center gap-2 active:scale-95 disabled:opacity-50"
                >
                  <Icon name={adding ? "check" : "book_2"} size={20} color={Colors.onPrimary} filled />
                  <Text className="text-white font-label-md">{adding ? t('bookDetail.adding') : t('common.addToLibrary')}</Text>
                </Pressable>
              )}
            </View>
          </View>

          {/* Description */}
          {displayDescription && (
            <View className="px-margin-page mt-8">
              <View className="flex-row items-center gap-3 mb-4">
                <View className="w-10 h-10 rounded-full bg-secondary-container items-center justify-center">
                  <Icon name="info" size={18} color={Colors.secondary} />
                </View>
                <Text className="font-headline-md text-on-surface">{t('bookDetail.about')}</Text>
              </View>
              <Text className="font-body-lg text-on-surface-variant leading-relaxed">
                {displayDescription}
              </Text>
            </View>
          )}

          {/* Reading Progress */}
          {localBookId && pageCount > 0 ? (
            <View className="px-margin-page mt-8">
              <View className="bg-surface-container-high/40 p-6 rounded-2xl border border-surface-variant">
                <View className="flex-row justify-between items-center mb-2">
                  <Text className="font-title-lg text-on-surface">{t('bookDetail.yourReading')}</Text>
                  <Text className="font-label-md text-primary">{currentPage} / {pageCount}</Text>
                </View>
                <ProgressBar progress={progressPct} />
                <Text className="mt-3 text-caption text-on-surface-variant">
                  {currentPage > 0 ? t('bookDetail.progress.complete', { pct: Math.round(progressPct) }) : t('bookDetail.progress.notStarted')}
                </Text>
              </View>
            </View>
          ) : stats && stats.sessionsCount > 0 ? (
            <View className="px-margin-page mt-8">
              <View className="bg-surface-container-high/40 p-6 rounded-2xl border border-surface-variant">
                <View className="flex-row justify-between items-center mb-2">
                  <Text className="font-title-lg text-on-surface">{t('bookDetail.yourReading')}</Text>
                  <Text className="font-label-md text-primary">{stats.totalMinutes} {t('common.min')}</Text>
                </View>
                <ProgressBar progress={Math.min((stats.totalPages / 300) * 100, 100)} />
                <Text className="mt-3 text-caption text-on-surface-variant italic">
                  {t(stats.sessionsCount !== 1 ? 'bookDetail.sessions.logged_other' : 'bookDetail.sessions.logged_one', { count: stats.sessionsCount })}
                </Text>
              </View>
            </View>
          ) : null}
        </ScrollView>
        )}
      </SafeAreaView>

      <Toast message={toast.message} icon={toast.icon} onDismiss={toast.dismiss} />

      <ConfirmModal
        visible={confirmStart}
        title={t('bookDetail.confirmStart.title')}
        message={t('bookDetail.confirmStart.message', { title: detail?.title ?? t('bookDetail.fallback.thisBook') })}
        confirmLabel={t('common.start')}
        icon="auto_stories"
        tone="primary"
        onCancel={() => setConfirmStart(false)}
        onConfirm={() => {
          setConfirmStart(false);
          router.push(`/reading-session?book_id=${localBookId}`);
        }}
      />
    </View>
  );
}
