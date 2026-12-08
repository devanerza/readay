import { supabase } from './supabase';
import { addDays, format, startOfWeek, subDays } from 'date-fns';
import { relatedBook } from './related-book';

export type ReadingSession = {
  id: string;
  user_id: string;
  book_id: string;
  duration_seconds: number;
  pages_read: number;
  target_minutes?: number;
  date: string;
  created_at: string;
};

type CompletionRow = {
  book_id: string;
  pages_read: number;
  books: { page_count: number | null } | { page_count: number | null }[] | null;
};

export type ReadingStats = {
  totalMinutes: number;
  totalPages: number;
  sessionsCount: number;
  thisWeekMinutes: number;
  streakDays: number;
  booksCompleted: number;
};

export async function getReadingStats(userId: string): Promise<ReadingStats> {
  const { data: sessions } = await supabase
    .from('reading_sessions')
    .select('duration_seconds, pages_read, date')
    .eq('user_id', userId);

  if (!sessions || sessions.length === 0) {
    return { totalMinutes: 0, totalPages: 0, sessionsCount: 0, thisWeekMinutes: 0, streakDays: 0, booksCompleted: 0 };
  }

  const totalMinutes = Math.round(sessions.reduce((s, r) => s + r.duration_seconds, 0) / 60);
  const totalPages = sessions.reduce((s, r) => s + (r.pages_read ?? 0), 0);

  const weekStart = startOfWeek(new Date(), { weekStartsOn: 1 });
  const thisWeekSessions = sessions.filter((s) => new Date(s.date) >= weekStart);
  const thisWeekMinutes = Math.round(thisWeekSessions.reduce((s, r) => s + r.duration_seconds, 0) / 60);

  const daysWithSessions = new Set(sessions.map((s) => s.date.slice(0, 10)));
  let streak = 0;
  const today = new Date();
  for (let i = 0; i < 365; i++) {
    const d = subDays(today, i);
    const key = d.toISOString().slice(0, 10);
    if (daysWithSessions.has(key)) streak++;
    else break;
  }

  const { data: completionRows } = await supabase
    .from('reading_sessions')
    .select('book_id, pages_read, books(page_count)')
    .eq('user_id', userId);

  const pagesByBook = new Map<string, { read: number; total: number | null }>();
  for (const row of (completionRows ?? []) as unknown as CompletionRow[]) {
    const entry = pagesByBook.get(row.book_id) ?? { read: 0, total: relatedBook(row.books)?.page_count ?? null };
    entry.read += row.pages_read ?? 0;
    pagesByBook.set(row.book_id, entry);
  }

  const booksCompleted = [...pagesByBook.values()].filter(
    (e) => e.total != null && e.total > 0 && e.read >= e.total
  ).length;

  return {
    totalMinutes,
    totalPages,
    sessionsCount: sessions.length,
    thisWeekMinutes,
    streakDays: streak,
    booksCompleted,
  };
}

export type DailySessionCount = { date: string; count: number };

// Dense, Monday-first day list so the contribution grid can render empty
// days directly. Dates are local calendar days (yyyy-MM-dd), not UTC slices,
// so a late-evening session lands on the day the reader actually saw.
export async function getDailySessionCounts(userId: string, weeksBack: number = 13): Promise<DailySessionCount[]> {
  const start = startOfWeek(subDays(new Date(), (weeksBack - 1) * 7), { weekStartsOn: 1 });
  const { data } = await supabase
    .from('reading_sessions')
    .select('date')
    .eq('user_id', userId)
    .gte('date', start.toISOString());

  const counts = new Map<string, number>();
  for (const row of data ?? []) {
    const key = format(new Date(row.date), 'yyyy-MM-dd');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return Array.from({ length: weeksBack * 7 }, (_, i) => {
    const key = format(addDays(start, i), 'yyyy-MM-dd');
    return { date: key, count: counts.get(key) ?? 0 };
  });
}

export type DailySessionCount = { date: string; count: number };

// Dense, Monday-first day list so the contribution grid can render empty
// days directly. Dates are local calendar days (yyyy-MM-dd), not UTC slices,
// so a late-evening session lands on the day the reader actually saw.
export async function getDailySessionCounts(userId: string, weeksBack: number = 13): Promise<DailySessionCount[]> {
  const start = startOfWeek(subDays(new Date(), (weeksBack - 1) * 7), { weekStartsOn: 1 });
  const { data } = await supabase
    .from('reading_sessions')
    .select('date')
    .eq('user_id', userId)
    .gte('date', start.toISOString());

  const counts = new Map<string, number>();
  for (const row of data ?? []) {
    const key = format(new Date(row.date), 'yyyy-MM-dd');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return Array.from({ length: weeksBack * 7 }, (_, i) => {
    const key = format(addDays(start, i), 'yyyy-MM-dd');
    return { date: key, count: counts.get(key) ?? 0 };
  });
}

function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

export async function createReadingSession(session: {
  user_id: string;
  book_id: string | null;
  duration_seconds: number;
  pages_read: number;
  target_minutes?: number;
  date: string;
}): Promise<string> {
  const id = generateId();
  const { error } = await supabase.from('reading_sessions').insert({ ...session, id });
  if (error) throw error;
  return id;
}

export async function updateSessionPages(sessionId: string, pagesRead: number) {
  const { error } = await supabase.from('reading_sessions').update({ pages_read: pagesRead }).eq('id', sessionId);
  if (error) throw error;
}

export type TargetPerformance = {
  averageSessionMinutes: number;
  averageTargetMinutes: number;
  metCount: number;
  exceededCount: number;
  fellShortCount: number;
  totalWithTarget: number;
};

export async function getTargetPerformance(userId: string): Promise<TargetPerformance> {
  const { data } = await supabase
    .from('reading_sessions')
    .select('duration_seconds, target_minutes')
    .eq('user_id', userId)
    .not('target_minutes', 'is', null);

  if (!data || data.length === 0) {
    return { averageSessionMinutes: 0, averageTargetMinutes: 0, metCount: 0, exceededCount: 0, fellShortCount: 0, totalWithTarget: 0 };
  }

  let totalSession = 0;
  let totalTarget = 0;
  let met = 0;
  let exceeded = 0;
  let fellShort = 0;

  for (const s of data) {
    const actual = s.duration_seconds / 60;
    const target = s.target_minutes!;
    totalSession += actual;
    totalTarget += target;
    if (actual >= target + 1) exceeded++;
    else if (actual >= target - 1) met++;
    else fellShort++;
  }

  return {
    averageSessionMinutes: Math.round(totalSession / data.length),
    averageTargetMinutes: Math.round(totalTarget / data.length),
    metCount: met,
    exceededCount: exceeded,
    fellShortCount: fellShort,
    totalWithTarget: data.length,
  };
}
