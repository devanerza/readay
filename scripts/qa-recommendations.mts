// QA harness for the Home recommendation scorer.
// Pure computation only -- no Supabase, no network.
// Run: npm run qa:recommendations
import {
  buildTasteProfile,
  mmrSelect,
  normalizeGenre,
  pickExplorationGenre,
  scoreCandidate,
  toSubjectQuery,
  type RecommendationCandidate,
  type TasteSession,
} from '../src/lib/recommendation-core.ts';
import { relatedBook } from '../src/lib/related-book.ts';

let pass = 0;
let fail = 0;

function check(name: string, condition: boolean, extra = '') {
  if (condition) {
    pass++;
    console.log('  PASS', name);
  } else {
    fail++;
    console.log('  FAIL', name, extra);
  }
}

const NOW = new Date(2026, 10, 22);
const iso = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9).toISOString();

function candidate(overrides: Partial<RecommendationCandidate> = {}): RecommendationCandidate {
  return {
    key: '/works/OL1W',
    openLibraryId: 'OL1W',
    title: 'A Book',
    author: 'An Author',
    coverUrl: null,
    subjects: ['Fiction'],
    pageCount: 300,
    rankPosition: 0,
    ...overrides,
  };
}

console.log('\n1) genre normalization + subject query mapping');
{
  check('sci-fi -> science fiction', normalizeGenre('Sci-Fi') === 'science fiction');
  check('food & cooking -> cooking', normalizeGenre('Food & Cooking') === 'cooking');
  check('OL mystery phrase -> mystery', normalizeGenre('Mystery and detective fiction') === 'mystery');
  check('subject query uses OL underscore', toSubjectQuery('Sci-Fi') === 'science_fiction');
}

console.log('\n2) cold start uses onboarding weights only');
{
  const profile = buildTasteProfile({ Mystery: 0.8, Fantasy: 0.2 }, [], NOW);
  check('no behavior', profile.hasBehavior === false);
  check('top affinity is mystery', Object.entries(profile.affinity).sort((a, b) => b[1] - a[1])[0][0] === 'mystery');
  check('default 20-minute session', profile.sessionMinutes === 20);
  check('no speed estimate', profile.readingSpeed === 0);
}

console.log('\n3) behavior shifts affinity + derives speed and session length');
{
  const sessions: TasteSession[] = [
    { genres: ['Fantasy'], durationSeconds: 3600, pagesRead: 300, pageCount: 300, date: iso(2026, 11, 20) },
    { genres: ['Fantasy'], durationSeconds: 3600, pagesRead: 300, pageCount: 300, date: iso(2026, 11, 21) },
  ];
  const profile = buildTasteProfile({ Mystery: 0.8, Fantasy: 0.2 }, sessions, NOW);
  check('has behavior', profile.hasBehavior === true);
  check('behavior dominates: fantasy is top', Object.entries(profile.affinity).sort((a, b) => b[1] - a[1])[0][0] === 'fantasy');
  check('reading speed = 300 pages/hour', profile.readingSpeed === 300);
  check('session length = 60 min', profile.sessionMinutes === 60);
  check('fantasy marked as read', profile.readGenres.has('fantasy'));
}

console.log('\n4) length fit penalizes a book that cannot fit the session budget');
{
  const profile = buildTasteProfile({ Fantasy: 1 }, [
    { genres: ['Fantasy'], durationSeconds: 1200, pagesRead: 50, pageCount: 400, date: iso(2026, 11, 21) },
  ], NOW);
  const short = scoreCandidate(candidate({ subjects: ['Fantasy'], pageCount: 80 }), profile);
  const long = scoreCandidate(candidate({ subjects: ['Fantasy'], pageCount: 1600, rankPosition: 0 }), profile);
  check('short book scores higher than 1600-page book', short > long, `${short} vs ${long}`);
}

console.log('\n5) rank position affects quality signal');
{
  const profile = buildTasteProfile({ Fantasy: 1 }, [], NOW);
  const top = scoreCandidate(candidate({ rankPosition: 0 }), profile);
  const bottom = scoreCandidate(candidate({ rankPosition: 19 }), profile);
  check('higher-ranked OL result scores higher', top > bottom, `${top} vs ${bottom}`);
}

console.log('\n6) MMR diversifies an all-same-genre result set');
{
  type Item = RecommendationCandidate & { score: number };
  const items: Item[] = [
    { ...candidate({ key: 'a', openLibraryId: 'a', subjects: ['Fantasy'] }), score: 0.9 },
    { ...candidate({ key: 'b', openLibraryId: 'b', subjects: ['Fantasy'] }), score: 0.88 },
    { ...candidate({ key: 'c', openLibraryId: 'c', subjects: ['History'] }), score: 0.6 },
  ];
  const picked = mmrSelect(items, 2, 0.7);
  check('second pick is the different genre', picked[1].openLibraryId === 'c', picked.map((p) => p.openLibraryId).join(','));
}

console.log('\n7) exploration pick is deterministic and avoids read genres');
{
  const readGenres = new Set(['mystery', 'fantasy', 'history', 'philosophy', 'psychology', 'travel', 'poetry', 'science']);
  const first = pickExplorationGenre(readGenres, 'user-1:2026-11-16');
  const second = pickExplorationGenre(readGenres, 'user-1:2026-11-16');
  check('same seed gives same genre', first === second);
  check('returns null when every option is read', first === null);
  check('unread genres yield a pick', pickExplorationGenre(new Set(['mystery']), 'user-1:2026-11-16') !== null);
}

console.log('\n8) to-one relation normalisation');
{
  const single = { a: 1 };
  check('single object returned as-is', relatedBook(single) === single);
  const first = { a: 1 };
  check('single-element array returns first element', relatedBook([first]) === first);
  check('empty array returns null', relatedBook([]) === null);
  check('null returns null', relatedBook(null) === null);
  check('undefined returns null', relatedBook(undefined) === null);
}

console.log('\n9) 30-day half-life: recent sessions outweigh stale ones');
{
  const thirtyDaysBefore = new Date(NOW.getTime() - 30 * 86_400_000);
  const sessions: TasteSession[] = [
    { genres: ['Fantasy'], durationSeconds: 3600, pagesRead: 300, pageCount: 300, date: NOW.toISOString() },
    { genres: ['History'], durationSeconds: 3600, pagesRead: 300, pageCount: 300, date: thirtyDaysBefore.toISOString() },
  ];
  const profile = buildTasteProfile({}, sessions, NOW);
  const fantasy = profile.affinity.fantasy;
  const history = profile.affinity.history;
  const ratio = fantasy / history;
  check('recent session outweighs one exactly 30 days stale', fantasy > history, `${fantasy} vs ${history}`);
  check('affinity ratio ~2 (30-day half-life)', ratio >= 1.8 && ratio <= 2.2, `${ratio}`);
}

console.log('\n10) behaviour flips the ranking of the same candidates');
{
  const fantasyCandidate = candidate({ subjects: ['Fantasy'] });
  const historyCandidate = candidate({ subjects: ['History'] });
  const fantasyReader: TasteSession[] = [
    { genres: ['Fantasy'], durationSeconds: 3600, pagesRead: 300, pageCount: 300, date: NOW.toISOString() },
  ];
  const historyReader: TasteSession[] = [
    { genres: ['History'], durationSeconds: 3600, pagesRead: 300, pageCount: 300, date: NOW.toISOString() },
  ];
  const profileA = buildTasteProfile({}, fantasyReader, NOW);
  const profileB = buildTasteProfile({}, historyReader, NOW);
  const fantasyOnA = scoreCandidate(fantasyCandidate, profileA);
  const historyOnA = scoreCandidate(historyCandidate, profileA);
  const fantasyOnB = scoreCandidate(fantasyCandidate, profileB);
  const historyOnB = scoreCandidate(historyCandidate, profileB);
  check('fantasy reader ranks fantasy candidate higher', fantasyOnA > historyOnA, `${fantasyOnA} vs ${historyOnA}`);
  check('history reader ranks history candidate higher', historyOnB > fantasyOnB, `${historyOnB} vs ${fantasyOnB}`);
}

console.log('\n11) mmrSelect is safe when the limit exceeds the pool');
{
  type Item = RecommendationCandidate & { score: number };
  const items: Item[] = [
    { ...candidate({ key: 'a', openLibraryId: 'a' }), score: 0.9 },
    { ...candidate({ key: 'b', openLibraryId: 'b' }), score: 0.8 },
  ];
  const picked = mmrSelect(items, 5, 0.7);
  check('returns all pool items when limit exceeds pool', picked.length === 2, `${picked.length}`);
  check('no duplicates', new Set(picked.map((p) => p.key)).size === picked.length, picked.map((p) => p.key).join(','));
}

console.log(`\n${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
