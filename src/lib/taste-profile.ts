import { supabase } from './supabase';
import { relatedBook } from './related-book';
import { buildTasteProfile, type TasteProfile, type TasteSession } from './recommendation-core';

type SessionRow = {
  book_id: string;
  duration_seconds: number;
  pages_read: number;
  date: string;
  books:
    | { genres: string[] | null; page_count: number | null }
    | { genres: string[] | null; page_count: number | null }[]
    | null;
};

/** The user's own reading sessions, newest first, mapped for taste scoring. */
export async function fetchTasteSessions(userId: string): Promise<TasteSession[]> {
  const { data } = await supabase
    .from('reading_sessions')
    .select('book_id, duration_seconds, pages_read, date, books(genres, page_count)')
    .eq('user_id', userId)
    .order('date', { ascending: false })
    .limit(200);

  return ((data ?? []) as unknown as SessionRow[]).map((row) => {
    const book = relatedBook(row.books);
    return {
      genres: book?.genres ?? [],
      durationSeconds: row.duration_seconds ?? 0,
      pagesRead: row.pages_read ?? 0,
      pageCount: book?.page_count ?? null,
      date: row.date,
    };
  });
}

/** Taste profile built from onboarding weights plus real reading behaviour. */
export async function getTasteProfile(
  userId: string,
  onboardingWeights: Record<string, number>,
): Promise<TasteProfile> {
  return buildTasteProfile(onboardingWeights, await fetchTasteSessions(userId));
}
