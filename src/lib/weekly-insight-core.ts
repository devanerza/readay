import { subDays, startOfWeek, differenceInDays } from 'date-fns';

export type Translate = (key: string, params?: Record<string, string | number>) => string;

export type WeeklyInsight = {
  narrative: string;
  consistencyScore: number;
  streakDays: number;
  recommendation: string;
  weekTotalMinutes: number;
  trend: 'up' | 'down' | 'stable';
};

export type SessionRow = {
  duration_seconds: number;
  date: string;
};

function pick<T>(arr: T[], seed: number): T {
  return arr[Math.abs(seed) % arr.length];
}

/**
 * Pure rule-based weekly insight computation (no I/O).
 * Extracted from weekly-coach.ts so it can be unit-tested without Supabase.
 */
export function computeWeeklyInsight(
  sessions: SessionRow[],
  today: Date = new Date(),
  translate: Translate,
): WeeklyInsight {
  const weekStart = startOfWeek(today, { weekStartsOn: 1 });
  const lastWeekStart = subDays(weekStart, 7);

  if (!sessions || sessions.length === 0) {
    return {
      narrative: translate('coach.noSessionsNarrative'),
      consistencyScore: 0,
      streakDays: 0,
      recommendation: translate('coach.noSessionsRecommendation'),
      weekTotalMinutes: 0,
      trend: 'stable',
    };
  }

  const thisWeekSessions = sessions.filter((s) => new Date(s.date) >= weekStart);
  const lastWeekSessions = sessions.filter((s) => new Date(s.date) < weekStart && new Date(s.date) >= lastWeekStart);

  const thisWeekMinutes = Math.round(thisWeekSessions.reduce((s, r) => s + r.duration_seconds, 0) / 60);
  const lastWeekMinutes = Math.round(lastWeekSessions.reduce((s, r) => s + r.duration_seconds, 0) / 60);

  const daysInWeek = 7;
  const daysReadThisWeek = new Set(thisWeekSessions.map((s) => s.date.slice(0, 10))).size;
  const consistencyScore = Math.round((daysReadThisWeek / daysInWeek) * 100);

  const allDates = sessions.map((s) => s.date.slice(0, 10));
  const uniqueDays = [...new Set(allDates)].sort().reverse();

  let streakDays = 0;
  for (const day of uniqueDays) {
    const [y, m, d] = day.split('-').map(Number);
    const localDay = new Date(y, m - 1, d);
    const expected = subDays(today, streakDays);
    if (differenceInDays(expected, localDay) === 0) streakDays++;
    else break;
  }

  const trend = thisWeekMinutes > lastWeekMinutes ? 'up' : thisWeekMinutes < lastWeekMinutes ? 'down' : 'stable';

  const narrativeTemplates = {
    up: [
      translate('coach.narrativeUp1', {
        minutes: thisWeekMinutes,
        lastMinutes: lastWeekMinutes,
        consistency: translate(consistencyScore >= 50 ? 'coach.consistencyGrowing' : 'coach.keepShowingUp'),
      }),
      translate('coach.narrativeUp2', {
        minutes: thisWeekMinutes,
        days: daysReadThisWeek,
        delta: thisWeekMinutes - lastWeekMinutes,
      }),
    ],
    down: [
      translate('coach.narrativeDown1', {
        minutes: thisWeekMinutes,
        lastMinutes: lastWeekMinutes,
      }),
      translate('coach.narrativeDown2', {
        minutes: thisWeekMinutes,
        lastMinutes: lastWeekMinutes,
      }),
    ],
    stable: [
      translate('coach.narrativeStable1', {
        minutes: thisWeekMinutes,
        lastMinutes: lastWeekMinutes,
      }),
      translate('coach.narrativeStable2', {
        minutes: thisWeekMinutes,
      }),
    ],
  };

  const recommendationTemplates = {
    high: [
      translate('coach.recommendationHigh1'),
      translate('coach.recommendationHigh2'),
    ],
    medium: [
      translate('coach.recommendationMedium1'),
      translate('coach.recommendationMedium2'),
    ],
    low: [
      translate('coach.recommendationLow1'),
      translate('coach.recommendationLow2'),
    ],
  };

  const seed = consistencyScore + weekStart.getDate();

  const recommendation = consistencyScore >= 70
    ? pick(recommendationTemplates.high, seed)
    : consistencyScore >= 40
    ? pick(recommendationTemplates.medium, seed)
    : pick(recommendationTemplates.low, seed);

  return {
    narrative: pick(narrativeTemplates[trend], seed),
    consistencyScore,
    streakDays,
    recommendation,
    weekTotalMinutes: thisWeekMinutes,
    trend,
  };
}
