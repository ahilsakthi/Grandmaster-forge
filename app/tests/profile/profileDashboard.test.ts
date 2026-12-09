// Pure aggregation + deterministic rules of the Profile dashboard (domain/profileDashboard.ts).
import { describe, expect, it } from 'vitest';
import {
  addDays, buildDashboard, buildInsights, emptyWindow, periodsFor, PROFILE_THRESHOLDS as T, rankMistakes, ratingOn, streakDays, sumDays,
  type DayFacts, type ProfileFacts,
} from '../../src/domain/profileDashboard';
import { demoProfileFacts } from '../../src/ui/demoProfile';

const TODAY = '2026-12-09';
const facts = (over: Partial<ProfileFacts> = {}): ProfileFacts => ({
  today: TODAY, rating: { current: 1600, provisional: false }, ratingHistory: [], activityDays: [], days: {}, window: emptyWindow(), ...over,
});
/** Spreads `f` over `n` consecutive days ending `endBack` days before today. */
function spread(n: number, endBack: number, f: DayFacts): Record<string, DayFacts> {
  const out: Record<string, DayFacts> = {};
  for (let i = 0; i < n; i++) out[addDays(TODAY, -(endBack + i))] = { ...f };
  return out;
}

describe('dates and periods', () => {
  it('WEEK = 7 daily points vs the 7 days before; MONTH = 4 weekly points vs the 4 weeks before', () => {
    const w = periodsFor('WEEK', TODAY);
    expect(w.buckets).toHaveLength(7);
    expect(w.current).toEqual({ from: '2026-12-03', to: TODAY });
    expect(w.previous).toEqual({ from: '2026-11-26', to: '2026-12-02' });
    expect(w.buckets[6]).toMatchObject({ label: 'Wed', from: TODAY, to: TODAY });
    const m = periodsFor('MONTH', TODAY);
    expect(m.buckets).toHaveLength(4);
    expect(m.current).toEqual({ from: '2026-11-12', to: TODAY });
    expect(m.previous).toEqual({ from: '2026-10-15', to: '2026-11-11' });
    expect(m.buckets[0]).toMatchObject({ label: '12 Nov', from: '2026-11-12', to: '2026-11-18' });
    expect(m.buckets[3]!.to).toBe(TODAY);
  });
  it('sumDays only counts days inside the range', () => {
    const s = sumDays({ '2026-12-01': { games: 2 }, '2026-12-05': { games: 1, minutes: 10 }, '2026-12-20': { games: 9 } }, '2026-12-02', '2026-12-09');
    expect(s.games).toBe(1);
    expect(s.minutes).toBe(10);
  });
});

describe('streak', () => {
  it('counts consecutive days ending today', () => expect(streakDays(['2026-12-07', '2026-12-08', '2026-12-09'], TODAY)).toBe(3));
  it('stays alive when today has no activity yet', () => expect(streakDays(['2026-12-07', '2026-12-08'], TODAY)).toBe(2));
  it('is 0 after a missed day', () => expect(streakDays(['2026-12-06', '2026-12-07'], TODAY)).toBe(0));
  it('a gap ends the run', () => expect(streakDays(['2026-12-04', '2026-12-06', '2026-12-08', '2026-12-09'], TODAY)).toBe(2));
});

describe('rating helpers', () => {
  const h = [{ day: '2026-10-01', rating: 1600 }, { day: '2026-11-10', rating: 1620 }];
  it('ratingOn = last stored value on or before the day, else null', () => {
    expect(ratingOn(h, '2026-09-30')).toBeNull();
    expect(ratingOn(h, '2026-10-01')).toBe(1600);
    expect(ratingOn(h, '2026-12-01')).toBe(1620);
  });
});

describe('trend metrics', () => {
  it('week accuracy: bucket needs 10+ moves, period needs 30+, delta only when both periods qualify', () => {
    const days: Record<string, DayFacts> = {
      '2026-12-09': { accSum: 80 * 12, accN: 12 }, '2026-12-08': { accSum: 50 * 9, accN: 9 }, '2026-12-07': { accSum: 70 * 20, accN: 20 },
      '2026-12-01': { accSum: 60 * 40, accN: 40 },
    };
    const m = buildDashboard('WEEK', facts({ days }), 'x').metrics.find((x) => x.id === 'accuracy')!;
    expect(m.buckets.map((b) => b.value)).toEqual([null, null, null, null, 70, null, 80]);
    expect(m.current).toBe(Math.round((960 + 450 + 1400) / 41)); // 69
    expect(m.previous).toBe(60);
    expect(m.delta).toBe(9);
    const few = buildDashboard('WEEK', facts({ days: { '2026-12-09': { accSum: 800, accN: 10 } } }), 'x').metrics.find((x) => x.id === 'accuracy')!;
    expect(few.current).toBeNull();
    expect(few.delta).toBeNull();
    expect(few.buckets[6]!.value).toBe(80);
  });
  it('puzzle success is a share, hidden below the sample size', () => {
    const days = { '2026-12-09': { puzzles: 10, puzzlesOk: 7 }, '2026-12-08': { puzzles: 4, puzzlesOk: 4 } };
    const m = buildDashboard('WEEK', facts({ days }), 'x').metrics.find((x) => x.id === 'puzzles')!;
    expect(m.buckets.map((b) => b.value)).toEqual([null, null, null, null, null, null, 70]);
    expect(m.current).toBe(79); // 11 of 14
    expect(m.delta).toBeNull();
  });
  it('minutes and games are exact totals with a signed delta (month = weekly bars)', () => {
    const days = { ...spread(7, 0, { games: 1, minutes: 10 }), ...spread(7, 28, { games: 2, minutes: 4 }) };
    const d = buildDashboard('MONTH', facts({ days }), 'x');
    const games = d.metrics.find((x) => x.id === 'games')!;
    const minutes = d.metrics.find((x) => x.id === 'minutes')!;
    expect(games.buckets.map((b) => b.value)).toEqual([0, 0, 0, 7]);
    expect(games.current).toBe(7); expect(games.previous).toBe(14); expect(games.delta).toBe(-7);
    expect(minutes.current).toBe(70); expect(minutes.previous).toBe(28); expect(minutes.delta).toBe(42);
  });
  it('rating: flat at the starting figure when never re-measured; delta null when history starts inside the period', () => {
    const flat = buildDashboard('MONTH', facts(), 'x').metrics[0]!;
    expect(flat.buckets.map((b) => b.value)).toEqual([1600, 1600, 1600, 1600]);
    expect(flat.delta).toBe(0);
    const moved = buildDashboard('WEEK', facts({ rating: { current: 1625, provisional: false }, ratingHistory: [{ day: '2026-11-01', rating: 1600 }, { day: '2026-12-05', rating: 1625 }] }), 'x').metrics[0]!;
    expect(moved.buckets.map((b) => b.value)).toEqual([1600, 1600, 1625, 1625, 1625, 1625, 1625]);
    expect(moved.previous).toBe(1600); expect(moved.delta).toBe(25);
    const fresh = buildDashboard('WEEK', facts({ rating: { current: 1625, provisional: true }, ratingHistory: [{ day: '2026-12-05', rating: 1625 }] }), 'x').metrics[0]!;
    expect(fresh.previous).toBeNull(); expect(fresh.delta).toBeNull();
    expect(fresh.buckets[0]!.value).toBeNull();
  });
  it('header: last-7-days summary, streak and provisional flag', () => {
    const days = { '2026-12-09': { games: 1, minutes: 20.4, puzzles: 6, puzzlesOk: 3 }, '2026-12-08': { games: 1, minutes: 10, puzzles: 4, puzzlesOk: 4 }, '2026-12-01': { games: 5 } };
    const d = buildDashboard('WEEK', facts({ days, activityDays: ['2026-12-01', '2026-12-08', '2026-12-09'], rating: { current: 1608, provisional: true } }), 'x');
    expect(d.header).toEqual({ rating: 1608, provisional: true, streakDays: 2, week: { games: 2, minutes: 30, puzzles: 10, puzzleSuccessPct: 70, activeDays: 2 } });
    expect(d.hasData).toBe(true);
  });
  it('a brand-new player has no data', () => expect(buildDashboard('WEEK', facts(), 'x').hasData).toBe(false));
});

describe('common mistakes ranking', () => {
  it('ranks by count, ignores one-offs, and caps the list', () => {
    const w = emptyWindow();
    w.phases.MIDDLEGAME.costly = 9; w.phases.OPENING.costly = 1; w.phases.ENDGAME.costly = 4;
    w.motifs = { FORK: 6, HANGING_PIECE: 4, PIN: 1, UNKNOWN_THING: 50 };
    w.openings = [{ name: 'Najdorf', games: 5, behind: 3 }, { name: 'Italian', games: 4, behind: 1 }];
    w.impulsiveCostly = 2; w.lostOnTime = 2;
    w.conversion = { ahead: 5, won: 2 };
    w.puzzleMisses = { forks: 5, pins: 2 };
    const r = rankMistakes(w);
    expect(r.map((x) => x.id)).toEqual(['phase-MIDDLEGAME', 'motif-FORK', 'puzzle-forks', 'phase-ENDGAME', 'motif-HANGING_PIECE']);
    expect(r[0]).toMatchObject({ count: 9, route: 'middlegame' });
    expect(r[1]).toMatchObject({ count: 6, route: 'tactics' });
    const all = rankMistakes({ ...w, puzzleMisses: { forks: 5 }, motifs: { FORK: 6, HANGING_PIECE: 4 } });
    expect(all.length).toBeLessThanOrEqual(T.MAX_ITEMS);
  });
  it('covers every kind: opening leak, time, conversion, puzzle theme (with the Train route where one exists)', () => {
    const w = emptyWindow();
    w.openings = [{ name: 'Najdorf', games: 5, behind: 3 }];
    w.impulsiveCostly = 3; w.lostOnTime = 2; w.conversion = { ahead: 5, won: 2 }; w.puzzleMisses = { forks: 3 };
    const by = Object.fromEntries(rankMistakes(w).map((x) => [x.id, x]));
    expect(by['opening-Najdorf']).toMatchObject({ kind: 'OPENING', count: 3, route: 'openings' });
    expect(by['time-fast']).toMatchObject({ kind: 'TIME', count: 3 });
    expect(by['time-fast']!.route).toBeUndefined();
    expect(by['time-lost']).toMatchObject({ kind: 'TIME', count: 2 });
    expect(by['convert']).toMatchObject({ kind: 'CONVERSION', count: 3, route: 'endgames' });
    expect(by['puzzle-forks']).toMatchObject({ kind: 'PUZZLE_THEME', count: 3, route: 'tactics' });
  });
  it('nothing repeating means an empty list', () => expect(rankMistakes(emptyWindow())).toEqual([]));
});

describe('Going well / Needs work rules', () => {
  const ids = (l: { items: { id: string }[] }) => l.items.map((i) => i.id);

  it('a new player gets the honest "Not enough games yet" message on both cards, never invented items', () => {
    const r = buildInsights(facts());
    expect(r.goingWell).toMatchObject({ status: 'NOT_ENOUGH', items: [] });
    expect(r.goingWell.message).toMatch(/^Not enough games yet/);
    expect(r.needsWork.message).toMatch(/^Not enough games yet/);
  });
  it('enough games but nothing notable says so instead of guessing', () => {
    const days = spread(4, 0, { games: 1, analysed: 1 }); // 4 games: enough to judge, too few for the clock rule
    const r = buildInsights(facts({ days }));
    expect(r.goingWell.status).toBe('NOTHING');
    expect(r.needsWork.status).toBe('NOTHING');
  });

  it('accuracy: needs 60+ moves in BOTH windows and a 2-point change', () => {
    const win = (acc: number, n: number, end: number) => spread(n, end, { accSum: acc * 10, accN: 10, analysed: 0 });
    const up = buildInsights(facts({ days: { ...win(80, 6, 0), ...win(70, 6, 30) } }));
    expect(ids(up.goingWell)).toContain('accuracy-up');
    expect(up.goingWell.items.find((i) => i.id === 'accuracy-up')!.detail).toBe('Accuracy is 80%, up 10 points from 70%.');
    expect(up.goingWell.items.find((i) => i.id === 'accuracy-up')!.source).toMatch(/last 30 days against the 30 before \(60 and 60 moves\)/);
    const down = buildInsights(facts({ days: { ...win(70, 6, 0), ...win(80, 6, 30) } }));
    expect(ids(down.needsWork)).toContain('accuracy-down');
    expect(ids(buildInsights(facts({ days: { ...win(71, 6, 0), ...win(70, 6, 30) } })).goingWell)).not.toContain('accuracy-up'); // +1 is noise
    expect(ids(buildInsights(facts({ days: { ...win(90, 5, 0), ...win(70, 6, 30) } })).goingWell)).not.toContain('accuracy-up'); // 50 moves: too few
  });

  it('blunders per game: both windows need 3 games; needs 25% and 0.3 per game change', () => {
    const w = (blunders: number, games: number, end: number) => spread(games, end, { analysed: 1, blunders: blunders / games });
    const better = buildInsights(facts({ days: { ...w(3, 3, 0), ...w(9, 3, 30) } }));
    expect(better.goingWell.items.find((i) => i.id === 'blunders-down')!.detail).toBe('1 blunder per game, down from 3.');
    const worse = buildInsights(facts({ days: { ...w(9, 3, 0), ...w(3, 3, 30) } }));
    expect(worse.needsWork.items.find((i) => i.id === 'blunders-up')!.detail).toBe('3 blunders per game, up from 1.');
    const small = buildInsights(facts({ days: { ...w(1, 2, 0), ...w(9, 3, 30) } }));
    expect(ids(small.goingWell)).not.toContain('blunders-down'); // only 2 games now
    const tiny = buildInsights(facts({ days: { ...w(3.6, 3, 0), ...w(3.3, 3, 30) } }));
    expect(ids(tiny.goingWell).concat(ids(tiny.needsWork))).not.toContain('blunders-up');
  });

  it('phases: strongest and weakest need 30+ moves each, two phases, and a 4-point gap from the average', () => {
    const w = emptyWindow();
    w.phases = { OPENING: { moves: 100, accSum: 100 * 86, costly: 0 }, MIDDLEGAME: { moves: 100, accSum: 100 * 70, costly: 0 }, ENDGAME: { moves: 100, accSum: 100 * 78, costly: 0 } };
    const r = buildInsights(facts({ window: w }));
    expect(r.goingWell.items.find((i) => i.id === 'phase-best-OPENING')!.detail).toBe('86% accuracy there, 8 points above your average.');
    expect(r.needsWork.items.find((i) => i.id === 'phase-worst-MIDDLEGAME')!.detail).toBe('70% accuracy there, 8 points below your average.');
    w.phases.ENDGAME.moves = 10; w.phases.MIDDLEGAME.moves = 10; // only one phase left with enough moves
    const one = buildInsights(facts({ window: w }));
    expect(ids(one.goingWell).concat(ids(one.needsWork))).toEqual([]);
  });

  it('puzzles, opening reviews, mistake reviews: sample size then good / bad thresholds', () => {
    const good = buildInsights(facts({ days: { [TODAY]: { puzzles: 20, puzzlesOk: 15, srsN: 25, srsOk: 21, journalN: 12, journalOk: 9 } } }));
    expect(ids(good.goingWell)).toEqual(expect.arrayContaining(['puzzles-good', 'srs-good', 'journal-good']));
    const bad = buildInsights(facts({ days: { [TODAY]: { puzzles: 20, puzzlesOk: 8, srsN: 25, srsOk: 12, journalN: 12, journalOk: 3 } } }));
    expect(ids(bad.needsWork)).toEqual(expect.arrayContaining(['puzzles-bad', 'srs-bad', 'journal-bad']));
    const thin = buildInsights(facts({ days: { [TODAY]: { puzzles: 14, puzzlesOk: 14, srsN: 19, srsOk: 19, journalN: 9, journalOk: 9 } } }));
    expect(ids(thin.goingWell)).toEqual([]);
  });

  it('move 15, conversion, speed, clock', () => {
    const w = emptyWindow();
    w.eval15 = { n: 6, sum: 3 }; // +0.5 average
    w.conversion = { ahead: 4, won: 1 };
    w.costlyMoves = 10; w.impulsiveCostly = 4; w.lostOnTime = 2;
    const r = buildInsights(facts({ window: w }));
    expect(r.goingWell.items.find((i) => i.id === 'start-good')!.detail).toBe('On average you are 0.5 pawns ahead by move 15.');
    expect(r.needsWork.items.find((i) => i.id === 'convert-bad')!.detail).toBe('You won only 1 of the 4 games where you were clearly ahead.');
    expect(r.needsWork.items.find((i) => i.id === 'too-fast')!.detail).toBe('4 of your 10 costly mistakes came right after a very quick move.');
    expect(r.needsWork.items.find((i) => i.id === 'lost-on-time')).toBeTruthy();
    w.eval15 = { n: 4, sum: -8 }; // too few games
    expect(ids(buildInsights(facts({ window: w })).needsWork)).not.toContain('start-bad');
    w.eval15 = { n: 5, sum: -2.5 };
    expect(ids(buildInsights(facts({ window: w })).needsWork)).toContain('start-bad');
    // clock under control needs 5+ analysed games and none lost on time
    w.lostOnTime = 0;
    const clock = buildInsights(facts({ window: w, days: spread(5, 0, { analysed: 1, games: 1 }) }));
    expect(ids(clock.goingWell)).toContain('clock-ok');
  });

  it('rating moves of 15+ points, measured against the rating from before the window', () => {
    const up = buildInsights(facts({ rating: { current: 1640, provisional: false }, ratingHistory: [{ day: '2026-10-01', rating: 1620 }] }));
    expect(up.goingWell.items.find((i) => i.id === 'rating-up')!.detail).toBe('Up 20 points, from 1620 to 1640.');
    const down = buildInsights(facts({ rating: { current: 1600, provisional: false }, ratingHistory: [{ day: '2026-10-01', rating: 1620 }] }));
    expect(ids(down.needsWork)).toContain('rating-down');
    const none = buildInsights(facts({ rating: { current: 1640, provisional: false }, ratingHistory: [{ day: '2026-12-05', rating: 1640 }] }));
    expect(ids(none.goingWell)).toEqual([]); // nothing from before the window to compare with
  });

  it('consistency and daily plan', () => {
    const act = (n: number) => Array.from({ length: n }, (_, i) => addDays(TODAY, -i));
    const good = buildInsights(facts({ activityDays: act(5) }));
    expect(good.goingWell.items.find((i) => i.id === 'consistent')!.detail).toBe('You trained on 5 of the last 7 days (5 days in a row).');
    const quiet = buildInsights(facts({ activityDays: ['2026-11-01', '2026-12-08'] }));
    expect(ids(quiet.needsWork)).toContain('quiet');
    expect(ids(buildInsights(facts({ activityDays: [TODAY] })).needsWork)).not.toContain('quiet'); // brand new: nothing to compare
    const plan = buildInsights(facts({ days: spread(6, 0, { sessions: 1, sessionsDone: 1 }) }));
    expect(ids(plan.goingWell)).toContain('plan-good');
    expect(plan.goingWell.items.find((i) => i.id === 'plan-good')!.detail).toBe('You finished 6 of 6 planned days.');
    expect(ids(buildInsights(facts({ days: spread(4, 0, { sessions: 1, sessionsDone: 1 }) })).goingWell)).not.toContain('plan-good'); // 4 < 5
    expect(ids(buildInsights(facts({ days: spread(6, 0, { sessions: 1, sessionsDone: 0 }) })).needsWork)).toContain('plan-bad');
  });

  it('every item names its source and period, and each list is capped at five', () => {
    const d = demoProfileFacts(TODAY);
    const r = buildInsights(d);
    for (const l of [r.goingWell, r.needsWork]) {
      expect(l.items.length).toBeLessThanOrEqual(T.MAX_ITEMS);
      for (const i of l.items) { expect(i.source).toMatch(/last \d+ days|last 7 days|last 14 days/); expect(i.detail).toMatch(/\d/); }
    }
  });
});

describe('demo facts run through the same rules', () => {
  it('give a populated dashboard with 3-5 items on both cards and ranked mistakes', () => {
    const d = buildDashboard('MONTH', demoProfileFacts(TODAY), 'x');
    expect(d.hasData).toBe(true);
    expect(d.goingWell.items.length).toBeGreaterThanOrEqual(3);
    expect(d.needsWork.items.length).toBeGreaterThanOrEqual(3);
    expect(d.mistakes.status).toBe('OK');
    expect(d.mistakes.items[0]!.count).toBeGreaterThanOrEqual(d.mistakes.items[1]!.count);
    expect(d.metrics.every((m) => m.buckets.length === 4)).toBe(true);
  });
  it('are deterministic', () => expect(buildDashboard('WEEK', demoProfileFacts(TODAY), 'x')).toEqual(buildDashboard('WEEK', demoProfileFacts(TODAY), 'x')));
});

describe('mistakes card status', () => {
  it('NOT_ENOUGH with fewer than 3 analysed games, NOTHING with enough games and no repeats', () => {
    expect(buildDashboard('WEEK', facts({ days: spread(2, 0, { analysed: 1 }) }), 'x').mistakes).toMatchObject({ status: 'NOT_ENOUGH', items: [] });
    expect(buildDashboard('WEEK', facts({ days: spread(3, 0, { analysed: 1 }) }), 'x').mistakes).toMatchObject({ status: 'NOTHING', items: [] });
  });
});
