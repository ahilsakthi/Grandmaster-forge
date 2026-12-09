// Profile dashboard: pure aggregation + deterministic rules. No database, no network, no engine, no LLM.
//
// `ProfileFacts` is a compact summary of what is already stored on the phone (collected by integration/realProfile.ts from
// games, game_moves, puzzle / Woodpecker / journal / middlegame attempts, SRS reviews, plan sessions and rating history; the demo
// build synthesises the same shape). `buildDashboard` turns it into the numbers and sentences the Profile tab shows.
//
// HONESTY RULES (every statement shown to the player follows them):
//  1. Every number comes from the facts; no number is invented or smoothed.
//  2. Every rule has a minimum sample size (the MIN_* constants below). Below it the rule stays silent, and a card with nothing
//     to say shows an honest "Not enough games yet" message instead of a guess.
//  3. Every statement carries a `source` line naming where the number comes from and the period it covers.
//  4. Dates are UTC calendar days (the same convention as the training plan).
import type {
  ProfileDashboard, ProfileInsight, ProfileInsightList, ProfileMetric, ProfileMistake, ProfileRange, RouteName,
} from '../ui/services';

// ---------------------------------------------------------------------------------------------------------------- thresholds
/**
 * All thresholds in one place. "Window" = the last ANALYSIS_DAYS days; "previous window" = the ANALYSIS_DAYS days before that.
 * The trend charts use their own periods (7 days / 4 weeks) and the MIN_* values for `bucket` / `period` below.
 */
export const PROFILE_THRESHOLDS = {
  /** Window used by "Common mistakes" and by "Going well / Needs work". */
  ANALYSIS_DAYS: 30,
  /** Fewer analysed games than this in the window: game-based statements are not made ("Not enough games yet"). */
  MIN_ANALYSED_GAMES: 3,
  /** Trend charts: analysed player moves needed for one accuracy point (a bucket) and for a whole period. */
  MIN_ACC_MOVES_BUCKET: 10,
  MIN_ACC_MOVES_PERIOD: 30,
  /** Trend charts: puzzle attempts needed for one success point and for a whole period. */
  MIN_PUZZLES_BUCKET: 5,
  MIN_PUZZLES_PERIOD: 10,
  /** Accuracy up/down is only reported when BOTH windows hold at least this many analysed moves and the change is at least ACC_DELTA_PTS. */
  MIN_ACC_MOVES_COMPARE: 60,
  ACC_DELTA_PTS: 2,
  /** Blunders per game: both windows need MIN_ANALYSED_GAMES games; the change must be >= BLUNDER_REL_CHANGE (25%) and >= BLUNDER_ABS_CHANGE (0.3 per game). */
  BLUNDER_REL_CHANGE: 0.25,
  BLUNDER_ABS_CHANGE: 0.3,
  /** Strongest / weakest phase: each phase needs this many moves, and must be PHASE_GAP_PTS above / below the player's overall accuracy. */
  MIN_PHASE_MOVES: 30,
  PHASE_GAP_PTS: 4,
  /** Puzzles (window): at least MIN_PUZZLES attempts; >= PUZZLE_GOOD_PCT is "going well", < PUZZLE_BAD_PCT is "needs work". */
  MIN_PUZZLES: 15,
  PUZZLE_GOOD_PCT: 70,
  PUZZLE_BAD_PCT: 50,
  /** Opening reviews (first-try correct, window): at least MIN_SRS reviews; >= SRS_GOOD_PCT good, < SRS_BAD_PCT bad. */
  MIN_SRS: 20,
  SRS_GOOD_PCT: 80,
  SRS_BAD_PCT: 60,
  /** Mistake reviews (clean solves, window): at least MIN_JOURNAL attempts; >= JOURNAL_GOOD_PCT good, < JOURNAL_BAD_PCT bad. */
  MIN_JOURNAL: 10,
  JOURNAL_GOOD_PCT: 70,
  JOURNAL_BAD_PCT: 40,
  /** Position after 15 moves (games from the standard start): at least MIN_EVAL15_GAMES games; average, in pawns, from the player's side. */
  MIN_EVAL15_GAMES: 5,
  EVAL15_GOOD_PAWNS: 0.3,
  EVAL15_BAD_PAWNS: -0.3,
  /** A game counts as "clearly worse by move 15" at or below this many pawns (opening leak) ... */
  OPENING_BEHIND_PAWNS: -0.7,
  /** ... and as "clearly better by move 15" at or above this many pawns (conversion test). */
  AHEAD_PAWNS: 1.0,
  /** Conversion: at least MIN_AHEAD_GAMES such games; won share >= CONVERT_GOOD_PCT good, <= CONVERT_BAD_PCT bad. */
  MIN_AHEAD_GAMES: 3,
  CONVERT_GOOD_PCT: 67,
  CONVERT_BAD_PCT: 34,
  /** Speed: needs MIN_SERIOUS costly mistakes; "too fast" when >= FAST_SHARE_PCT of them came after an impulsive-fast move. */
  MIN_SERIOUS: 8,
  FAST_SHARE_PCT: 35,
  /** Clock: >= LOST_ON_TIME_BAD games lost on time is a problem; "clock under control" needs MIN_GAMES_CLOCK games and none lost on time. */
  LOST_ON_TIME_BAD: 2,
  MIN_GAMES_CLOCK: 5,
  /** Rating: change over the window (needs a stored rating from before the window) of at least RATING_DELTA points. */
  RATING_DELTA: 15,
  /** Consistency (last 7 days): >= ACTIVE_GOOD days is good; <= ACTIVE_BAD is a problem, but only for a player who was active before. */
  ACTIVE_GOOD_DAYS: 4,
  ACTIVE_BAD_DAYS: 1,
  /** Daily plan (last 14 days): at least MIN_SESSIONS planned days; finished share >= PLAN_GOOD_PCT good, <= PLAN_BAD_PCT bad. */
  MIN_SESSIONS: 5,
  PLAN_GOOD_PCT: 70,
  PLAN_BAD_PCT: 30,
  /** Common mistakes: a game-based mistake must repeat at least MIN_REPEAT times, a missed puzzle theme at least MIN_REPEAT_PUZZLE times. */
  MIN_REPEAT: 2,
  MIN_REPEAT_PUZZLE: 3,
  /** Most items shown per list. */
  MAX_ITEMS: 5,
  /** Time counted for one attempt or one move is capped (a phone left open must not count as study). Applied when facts are collected. */
  MAX_ITEM_MS: 600_000,
} as const;
const T = PROFILE_THRESHOLDS;

// ---------------------------------------------------------------------------------------------------------------- facts
export interface DayFacts {
  /** Finished games (any source, including imported). */
  games?: number;
  /** Finished games whose analysis is complete. */
  analysed?: number;
  /** Minutes of thinking time on the player's own moves and attempts (games, puzzles, reviews). */
  minutes?: number;
  /** Puzzle attempts (ladder, warm-up, Woodpecker) and how many were solved. Level-check puzzles are not counted. */
  puzzles?: number; puzzlesOk?: number;
  /** Sum of per-move accuracy (0-100) and number of analysed player moves. */
  accSum?: number; accN?: number;
  /** Analysed player moves graded Blunder, and Mistake or Blunder ("costly"). */
  blunders?: number; costly?: number;
  /** Opening-line reviews answered right first time. */
  srsN?: number; srsOk?: number;
  /** Mistake-review attempts and clean solves. */
  journalN?: number; journalOk?: number;
  /** Planned training days and how many were finished. */
  sessions?: number; sessionsDone?: number;
}

export type PhaseName = 'OPENING' | 'MIDDLEGAME' | 'ENDGAME';

/** Facts that only matter for the last ANALYSIS_DAYS days. */
export interface WindowFacts {
  phases: Record<PhaseName, { moves: number; accSum: number; costly: number }>;
  /** Costly moves by the first tactical motif the coach found (HANGING_PIECE, FORK, ...). */
  motifs: Record<string, number>;
  /** Missed puzzles by plain theme name (see PUZZLE_THEME_NAMES). */
  puzzleMisses: Record<string, number>;
  /** Costly moves, and how many of them were flagged impulsive-fast. */
  costlyMoves: number; impulsiveCostly: number;
  /** Games lost on time. */
  lostOnTime: number;
  /** Games from the standard start with an opening name: how many, and how many were clearly worse by move 15. */
  openings: { name: string; games: number; behind: number }[];
  /** Position after 15 moves, pawns from the player's side. */
  eval15: { n: number; sum: number };
  /** Games clearly better by move 15 and how many of those were won. */
  conversion: { ahead: number; won: number };
}

export interface ProfileFacts {
  /** UTC day, YYYY-MM-DD. */
  today: string;
  rating: { current: number; provisional: boolean };
  /** App rating changes, oldest first. */
  ratingHistory: { day: string; rating: number }[];
  /** Every UTC day with a finished game or any training (long enough for streaks). */
  activityDays: string[];
  days: Record<string, DayFacts>;
  window: WindowFacts;
}

export function emptyWindow(): WindowFacts {
  return {
    phases: { OPENING: { moves: 0, accSum: 0, costly: 0 }, MIDDLEGAME: { moves: 0, accSum: 0, costly: 0 }, ENDGAME: { moves: 0, accSum: 0, costly: 0 } },
    motifs: {}, puzzleMisses: {}, costlyMoves: 0, impulsiveCostly: 0, lostOnTime: 0, openings: [], eval15: { n: 0, sum: 0 }, conversion: { ahead: 0, won: 0 },
  };
}

// ---------------------------------------------------------------------------------------------------------------- dates
const DAY_MS = 86_400_000;
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weekdayLabel = (day: string) => WEEKDAY[new Date(`${day}T00:00:00Z`).getUTCDay()]!;
const dayMonthLabel = (day: string) => `${Number(day.slice(8, 10))} ${MONTH[Number(day.slice(5, 7)) - 1]}`;
const inRange = (d: string, from: string, to: string) => d >= from && d <= to;

interface Bucket { label: string; from: string; to: string }
export interface Periods { current: { from: string; to: string }; previous: { from: string; to: string }; buckets: Bucket[]; names: { current: string; previous: string } }

/** WEEK: 7 daily points, compared with the 7 days before. MONTH: 4 weekly points (28 days), compared with the 4 weeks before. */
export function periodsFor(range: ProfileRange, today: string): Periods {
  if (range === 'WEEK') {
    const buckets: Bucket[] = [];
    for (let i = 6; i >= 0; i--) { const d = addDays(today, -i); buckets.push({ label: weekdayLabel(d), from: d, to: d }); }
    return { current: { from: addDays(today, -6), to: today }, previous: { from: addDays(today, -13), to: addDays(today, -7) }, buckets,
      names: { current: 'Last 7 days', previous: 'the 7 days before' } };
  }
  const buckets: Bucket[] = [];
  for (let i = 0; i < 4; i++) { const from = addDays(today, -27 + 7 * i); buckets.push({ label: dayMonthLabel(from), from, to: addDays(from, 6) }); }
  return { current: { from: addDays(today, -27), to: today }, previous: { from: addDays(today, -55), to: addDays(today, -28) }, buckets,
    names: { current: 'Last 4 weeks', previous: 'the 4 weeks before' } };
}

// ---------------------------------------------------------------------------------------------------------------- sums
type NumKey = Exclude<keyof DayFacts, never>;
export function sumDays(days: Record<string, DayFacts>, from: string, to: string): Required<DayFacts> {
  const t: Required<DayFacts> = { games: 0, analysed: 0, minutes: 0, puzzles: 0, puzzlesOk: 0, accSum: 0, accN: 0, blunders: 0, costly: 0, srsN: 0, srsOk: 0, journalN: 0, journalOk: 0, sessions: 0, sessionsDone: 0 };
  for (const [d, f] of Object.entries(days)) {
    if (!inRange(d, from, to)) continue;
    for (const k of Object.keys(t) as NumKey[]) t[k] += f[k] ?? 0;
  }
  return t;
}
const round1 = (x: number) => Math.round(x * 10) / 10;
const pct = (ok: number, n: number) => Math.round((100 * ok) / n);

/** Last stored app rating on or before `day`; null when there is none. */
export function ratingOn(history: { day: string; rating: number }[], day: string): number | null {
  let r: number | null = null;
  for (const h of history) { if (h.day <= day) r = h.rating; else break; }
  return r;
}

/** Consecutive active days ending today, or ending yesterday when today has no activity yet (the streak is still alive). */
export function streakDays(activityDays: Iterable<string>, today: string): number {
  const set = new Set(activityDays);
  let d = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (set.has(d)) { n++; d = addDays(d, -1); }
  return n;
}

// ---------------------------------------------------------------------------------------------------------------- trends
function metricAccuracy(f: ProfileFacts, p: Periods): ProfileMetric {
  const value = (from: string, to: string, min: number) => { const s = sumDays(f.days, from, to); return s.accN >= min ? Math.round(s.accSum / s.accN) : null; };
  const cur = value(p.current.from, p.current.to, T.MIN_ACC_MOVES_PERIOD);
  const prev = value(p.previous.from, p.previous.to, T.MIN_ACC_MOVES_PERIOD);
  const moves = sumDays(f.days, p.current.from, p.current.to).accN;
  return {
    id: 'accuracy', label: 'Game accuracy', unit: '%', kind: 'line',
    buckets: p.buckets.map((b) => ({ label: b.label, value: value(b.from, b.to, T.MIN_ACC_MOVES_BUCKET) })),
    current: cur, previous: prev, delta: cur !== null && prev !== null ? cur - prev : null,
    basis: moves > 0 ? `From ${moves} analysed moves. A point needs ${T.MIN_ACC_MOVES_BUCKET}+ moves.` : 'No analysed games in this period yet.',
  };
}

function metricPuzzles(f: ProfileFacts, p: Periods): ProfileMetric {
  const value = (from: string, to: string, min: number) => { const s = sumDays(f.days, from, to); return s.puzzles >= min ? pct(s.puzzlesOk, s.puzzles) : null; };
  const cur = value(p.current.from, p.current.to, T.MIN_PUZZLES_PERIOD);
  const prev = value(p.previous.from, p.previous.to, T.MIN_PUZZLES_PERIOD);
  const n = sumDays(f.days, p.current.from, p.current.to).puzzles;
  return {
    id: 'puzzles', label: 'Puzzles solved', unit: '%', kind: 'line',
    buckets: p.buckets.map((b) => ({ label: b.label, value: value(b.from, b.to, T.MIN_PUZZLES_BUCKET) })),
    current: cur, previous: prev, delta: cur !== null && prev !== null ? cur - prev : null,
    basis: n > 0 ? `From ${n} puzzles. A point needs ${T.MIN_PUZZLES_BUCKET}+ puzzles.` : 'No puzzles in this period yet.',
  };
}

function metricCount(f: ProfileFacts, p: Periods, key: 'minutes' | 'games'): ProfileMetric {
  const total = (from: string, to: string) => { const v = sumDays(f.days, from, to)[key]; return key === 'minutes' ? Math.round(v) : v; };
  const cur = total(p.current.from, p.current.to);
  const prev = total(p.previous.from, p.previous.to);
  return {
    id: key, label: key === 'minutes' ? 'Minutes trained' : 'Games played', unit: key === 'minutes' ? ' min' : '', kind: 'bars',
    buckets: p.buckets.map((b) => ({ label: b.label, value: total(b.from, b.to) })),
    current: cur, previous: prev, delta: cur - prev,
    basis: key === 'minutes' ? 'Thinking time in games, puzzles and reviews.' : 'Finished games, including imported ones.',
  };
}

function metricRating(f: ProfileFacts, p: Periods): ProfileMetric {
  const flat = f.ratingHistory.length === 0; // never re-measured: the rating is still your starting figure, so it is honestly flat
  const at = (day: string) => (flat ? f.rating.current : ratingOn(f.ratingHistory, day));
  const cur = f.rating.current;
  const prev = at(p.previous.to);
  return {
    id: 'rating', label: 'Rating', unit: '', kind: 'line',
    buckets: p.buckets.map((b) => ({ label: b.label, value: b.to >= f.today ? cur : at(b.to) })),
    current: cur, previous: prev, delta: prev === null ? null : cur - prev,
    basis: flat ? 'Your starting rating. It changes after your first games and the monthly check.' : 'Your app rating. It changes after games and the monthly check.',
  };
}

// ---------------------------------------------------------------------------------------------------------------- common mistakes
const PHASE_WORD: Record<PhaseName, string> = { OPENING: 'opening', MIDDLEGAME: 'middlegame', ENDGAME: 'endgame' };
const PHASE_ROUTE: Record<PhaseName, RouteName> = { OPENING: 'openings', MIDDLEGAME: 'middlegame', ENDGAME: 'endgames' };
const MOTIF_TEXT: Record<string, { title: string; line: string }> = {
  HANGING_PIECE: { title: 'Pieces left hanging', line: 'A piece was left where it could be taken for free.' },
  FORK: { title: 'Forks', line: 'One enemy piece attacked two of yours at once.' },
  PIN: { title: 'Pins', line: 'A piece could not move because something more valuable stood behind it.' },
  SKEWER: { title: 'Skewers', line: 'A valuable piece was forced to move and a piece behind it was lost.' },
  DISCOVERED_ATTACK: { title: 'Discovered attacks', line: 'Moving one piece uncovered an attack by another.' },
  BACK_RANK_WEAKNESS: { title: 'Back-rank weakness', line: 'Your king had no escape square on the back row.' },
  OVERLOADED_DEFENDER: { title: 'Overloaded defenders', line: 'One of your pieces had too many jobs to do.' },
  MATE_THREAT: { title: 'Checkmate threats', line: 'A checkmate threat was missed.' },
};
/** Puzzle themes worth naming to a player, in plain words. Other theme tags (opening, middlegame, short, ...) are ignored. */
export const PUZZLE_THEME_NAMES: Record<string, string> = {
  fork: 'forks', pin: 'pins', skewer: 'skewers', discoveredAttack: 'discovered attacks', hangingPiece: 'hanging pieces', backRankMate: 'back-rank mates',
  mateIn1: 'mate in one', mateIn2: 'mate in two', mateIn3: 'mate in three', trappedPiece: 'trapped pieces', attraction: 'attraction tactics',
  deflection: 'deflection tactics', sacrifice: 'sacrifices', quietMove: 'quiet moves', zugzwang: 'zugzwang', promotion: 'promotion tactics',
  defensiveMove: 'defensive moves', exposedKing: 'exposed kings', interference: 'interference tactics', clearance: 'clearance tactics',
  xRayAttack: 'x-ray attacks', doubleCheck: 'double checks', smotheredMate: 'smothered mates', capturingDefender: 'capturing the defender',
  intermezzo: 'in-between moves', kingsideAttack: 'kingside attacks', queensideAttack: 'queenside attacks', pawnEndgame: 'pawn endgames',
  rookEndgame: 'rook endgames', bishopEndgame: 'bishop endgames', knightEndgame: 'knight endgames', queenEndgame: 'queen endgames',
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Ranks the recurring mistakes of the window, most frequent first (ties: game mistakes before puzzle misses). Pure. */
export function rankMistakes(w: WindowFacts): ProfileMistake[] {
  const out: (ProfileMistake & { rank: number })[] = [];
  for (const ph of ['OPENING', 'MIDDLEGAME', 'ENDGAME'] as PhaseName[]) {
    const c = w.phases[ph].costly;
    if (c >= T.MIN_REPEAT) out.push({ id: `phase-${ph}`, kind: 'PHASE', title: `Costly moves in the ${PHASE_WORD[ph]}`, count: c, rank: 0, route: PHASE_ROUTE[ph],
      description: `${plural(c, 'move', 'moves')} in the ${PHASE_WORD[ph]} gave away a lot of ground.` });
  }
  for (const [m, c] of Object.entries(w.motifs)) {
    const text = MOTIF_TEXT[m];
    if (text && c >= T.MIN_REPEAT) out.push({ id: `motif-${m}`, kind: 'TACTIC', title: text.title, count: c, rank: 1, route: 'tactics', description: text.line });
  }
  for (const o of w.openings) {
    if (o.behind >= T.MIN_REPEAT) out.push({ id: `opening-${o.name}`, kind: 'OPENING', title: `Opening trouble: ${o.name}`, count: o.behind, rank: 2, route: 'openings',
      description: `You were clearly worse by move 15 in ${o.behind} of ${plural(o.games, 'game', 'games')} with it.` });
  }
  if (w.impulsiveCostly >= T.MIN_REPEAT) out.push({ id: 'time-fast', kind: 'TIME', title: 'Moving too fast', count: w.impulsiveCostly, rank: 3,
    description: `${plural(w.impulsiveCostly, 'costly mistake', 'costly mistakes')} came right after a very quick move.` });
  if (w.lostOnTime >= T.MIN_REPEAT) out.push({ id: 'time-lost', kind: 'TIME', title: 'Running out of time', count: w.lostOnTime, rank: 3,
    description: `You lost ${plural(w.lostOnTime, 'game', 'games')} because your clock ran out.` });
  const slipped = w.conversion.ahead - w.conversion.won;
  if (slipped >= T.MIN_REPEAT) out.push({ id: 'convert', kind: 'CONVERSION', title: 'Winning positions not finished', count: slipped, rank: 3, route: 'endgames',
    description: `You were clearly ahead by move 15 in ${plural(w.conversion.ahead, 'game', 'games')} but won only ${w.conversion.won}.` });
  for (const [theme, c] of Object.entries(w.puzzleMisses)) {
    if (c >= T.MIN_REPEAT_PUZZLE) out.push({ id: `puzzle-${theme}`, kind: 'PUZZLE_THEME', title: `Puzzles: ${theme}`, count: c, rank: 4, route: 'tactics',
      description: `You missed ${plural(c, 'puzzle', 'puzzles')} about ${theme} recently.` });
  }
  return out.sort((a, b) => b.count - a.count || a.rank - b.rank || a.id.localeCompare(b.id)).slice(0, T.MAX_ITEMS)
    .map(({ rank: _rank, ...rest }) => rest);
}

// ---------------------------------------------------------------------------------------------------------------- going well / needs work
interface Rule { good?: ProfileInsight; bad?: ProfileInsight }

/**
 * The rules, in the order they are listed (the first MAX_ITEMS that fire are shown). Each rule is a pure function of the facts and
 * returns nothing when its minimum sample is not met. Sources always name the period.
 */
function rules(f: ProfileFacts): Rule[] {
  const today = f.today;
  const cur = { from: addDays(today, -(T.ANALYSIS_DAYS - 1)), to: today };
  const prev = { from: addDays(today, -(2 * T.ANALYSIS_DAYS - 1)), to: addDays(today, -T.ANALYSIS_DAYS) };
  const c = sumDays(f.days, cur.from, cur.to);
  const p = sumDays(f.days, prev.from, prev.to);
  const w = f.window;
  const win = `last ${T.ANALYSIS_DAYS} days`;
  const out: Rule[] = [];

  // 1. Rating: now vs the stored rating from before the window.
  const before = ratingOn(f.ratingHistory, prev.to);
  if (before !== null) {
    const d = f.rating.current - before;
    const src = `App rating history, ${win}`;
    if (d >= T.RATING_DELTA) out.push({ good: { id: 'rating-up', title: 'Your rating is rising', detail: `Up ${d} points, from ${before} to ${f.rating.current}.`, source: src } });
    else if (d <= -T.RATING_DELTA) out.push({ bad: { id: 'rating-down', title: 'Your rating has slipped', detail: `Down ${-d} points, from ${before} to ${f.rating.current}.`, source: src } });
  }

  // 2. Accuracy: window vs previous window (both need MIN_ACC_MOVES_COMPARE analysed moves).
  if (c.accN >= T.MIN_ACC_MOVES_COMPARE && p.accN >= T.MIN_ACC_MOVES_COMPARE) {
    const a = Math.round(c.accSum / c.accN), b = Math.round(p.accSum / p.accN), d = a - b;
    const src = `Game analysis, ${win} against the ${T.ANALYSIS_DAYS} before (${c.accN} and ${p.accN} moves)`;
    if (d >= T.ACC_DELTA_PTS) out.push({ good: { id: 'accuracy-up', title: 'Your moves are more accurate', detail: `Accuracy is ${a}%, up ${d} ${d === 1 ? 'point' : 'points'} from ${b}%.`, source: src } });
    else if (d <= -T.ACC_DELTA_PTS) out.push({ bad: { id: 'accuracy-down', title: 'Your moves are less accurate', detail: `Accuracy is ${a}%, down ${-d} ${d === -1 ? 'point' : 'points'} from ${b}%.`, source: src } });
  }

  // 3. Big blunders per game: window vs previous window (both need MIN_ANALYSED_GAMES analysed games).
  if (c.analysed >= T.MIN_ANALYSED_GAMES && p.analysed >= T.MIN_ANALYSED_GAMES) {
    const a = c.blunders / c.analysed, b = p.blunders / p.analysed;
    const src = `Game analysis, ${win} against the ${T.ANALYSIS_DAYS} before (${c.analysed} and ${p.analysed} games)`;
    const detail = (word: string) => `${round1(a)} ${round1(a) === 1 ? 'blunder' : 'blunders'} per game, ${word} ${round1(b)}.`;
    if (b - a >= T.BLUNDER_ABS_CHANGE && (b - a) / b >= T.BLUNDER_REL_CHANGE) out.push({ good: { id: 'blunders-down', title: 'Fewer big blunders', detail: detail('down from'), source: src } });
    else if (a - b >= T.BLUNDER_ABS_CHANGE && (b === 0 || (a - b) / b >= T.BLUNDER_REL_CHANGE)) out.push({ bad: { id: 'blunders-up', title: 'More big blunders', detail: detail('up from'), source: src } });
  }

  // 4. Strongest / weakest phase (each phase needs MIN_PHASE_MOVES moves; at least two phases must qualify).
  const phases = (['OPENING', 'MIDDLEGAME', 'ENDGAME'] as PhaseName[]).filter((ph) => w.phases[ph].moves >= T.MIN_PHASE_MOVES);
  if (phases.length >= 2) {
    const totalMoves = phases.reduce((s, ph) => s + w.phases[ph].moves, 0);
    const overall = phases.reduce((s, ph) => s + w.phases[ph].accSum, 0) / totalMoves;
    const acc = (ph: PhaseName) => w.phases[ph].accSum / w.phases[ph].moves;
    const sorted = [...phases].sort((x, y) => acc(y) - acc(x));
    const best = sorted[0]!, worst = sorted[sorted.length - 1]!;
    const src = `Game analysis, ${win} (${totalMoves} moves in phases with ${T.MIN_PHASE_MOVES}+ moves)`;
    if (acc(best) - overall >= T.PHASE_GAP_PTS) out.push({ good: { id: `phase-best-${best}`, title: `Strongest part: the ${PHASE_WORD[best]}`, detail: `${Math.round(acc(best))}% accuracy there, ${Math.round(acc(best) - overall)} points above your average.`, source: src } });
    if (overall - acc(worst) >= T.PHASE_GAP_PTS) out.push({ bad: { id: `phase-worst-${worst}`, title: `Weakest part: the ${PHASE_WORD[worst]}`, detail: `${Math.round(acc(worst))}% accuracy there, ${Math.round(overall - acc(worst))} points below your average.`, source: src } });
  }

  // 5. Puzzles.
  if (c.puzzles >= T.MIN_PUZZLES) {
    const r = pct(c.puzzlesOk, c.puzzles);
    const src = `Puzzle attempts, ${win} (${c.puzzles} puzzles)`;
    if (r >= T.PUZZLE_GOOD_PCT) out.push({ good: { id: 'puzzles-good', title: 'Puzzles are going well', detail: `You solved ${r}% of them (${c.puzzlesOk} of ${c.puzzles}).`, source: src } });
    else if (r < T.PUZZLE_BAD_PCT) out.push({ bad: { id: 'puzzles-bad', title: 'Puzzles are tough right now', detail: `You solved ${r}% of them (${c.puzzlesOk} of ${c.puzzles}).`, source: src } });
  }

  // 6. How games start: average position after move 15.
  if (w.eval15.n >= T.MIN_EVAL15_GAMES) {
    const e = w.eval15.sum / w.eval15.n;
    const src = `Game analysis at move 15, ${win} (${w.eval15.n} games)`;
    if (e >= T.EVAL15_GOOD_PAWNS) out.push({ good: { id: 'start-good', title: 'You start games well', detail: `On average you are ${round1(e)} pawns ahead by move 15.`, source: src } });
    else if (e <= T.EVAL15_BAD_PAWNS) out.push({ bad: { id: 'start-bad', title: 'You often start games behind', detail: `On average you are ${round1(-e)} pawns behind by move 15.`, source: src } });
  }

  // 7. Finishing won positions.
  if (w.conversion.ahead >= T.MIN_AHEAD_GAMES) {
    const r = pct(w.conversion.won, w.conversion.ahead);
    const src = `Games clearly ahead at move 15, ${win} (${w.conversion.ahead} games)`;
    if (r >= T.CONVERT_GOOD_PCT) out.push({ good: { id: 'convert-good', title: 'You finish winning positions', detail: `You won ${w.conversion.won} of the ${w.conversion.ahead} games where you were clearly ahead.`, source: src } });
    else if (r <= T.CONVERT_BAD_PCT) out.push({ bad: { id: 'convert-bad', title: 'Winning positions slip away', detail: `You won only ${w.conversion.won} of the ${w.conversion.ahead} games where you were clearly ahead.`, source: src } });
  }

  // 8. Speed and clock.
  if (w.costlyMoves >= T.MIN_SERIOUS && pct(w.impulsiveCostly, w.costlyMoves) >= T.FAST_SHARE_PCT) {
    out.push({ bad: { id: 'too-fast', title: 'Moving too fast', detail: `${w.impulsiveCostly} of your ${w.costlyMoves} costly mistakes came right after a very quick move.`, source: `Game analysis, ${win}` } });
  }
  if (w.lostOnTime >= T.LOST_ON_TIME_BAD) out.push({ bad: { id: 'lost-on-time', title: 'Running out of time', detail: `You lost ${w.lostOnTime} games on the clock.`, source: `Finished games, ${win}` } });
  else if (c.analysed >= T.MIN_GAMES_CLOCK && w.lostOnTime === 0) out.push({ good: { id: 'clock-ok', title: 'Your clock is under control', detail: `No game lost on time in your last ${c.analysed} analysed games.`, source: `Finished games, ${win}` } });

  // 9. Opening memory (first-try answers in opening reviews).
  if (c.srsN >= T.MIN_SRS) {
    const r = pct(c.srsOk, c.srsN);
    const src = `Opening reviews, ${win} (${c.srsN} answers)`;
    if (r >= T.SRS_GOOD_PCT) out.push({ good: { id: 'srs-good', title: 'Opening lines are sticking', detail: `${r}% of your opening answers were right first time.`, source: src } });
    else if (r < T.SRS_BAD_PCT) out.push({ bad: { id: 'srs-bad', title: 'Opening lines are slipping', detail: `Only ${r}% of your opening answers were right first time.`, source: src } });
  }

  // 10. Fixing your own mistakes (mistake reviews solved cleanly).
  if (c.journalN >= T.MIN_JOURNAL) {
    const r = pct(c.journalOk, c.journalN);
    const src = `Mistake reviews, ${win} (${c.journalN} attempts)`;
    if (r >= T.JOURNAL_GOOD_PCT) out.push({ good: { id: 'journal-good', title: 'You fix your own mistakes', detail: `${r}% of your mistake reviews were solved cleanly.`, source: src } });
    else if (r < T.JOURNAL_BAD_PCT) out.push({ bad: { id: 'journal-bad', title: 'Old mistakes keep coming back', detail: `Only ${r}% of your mistake reviews were solved cleanly.`, source: src } });
  }

  // 11. Consistency: active days in the last 7 days.
  const week = { from: addDays(today, -6), to: today };
  const active = f.activityDays.filter((d) => inRange(d, week.from, week.to)).length;
  const hadBefore = f.activityDays.some((d) => d < week.from);
  const streak = streakDays(f.activityDays, today);
  if (active >= T.ACTIVE_GOOD_DAYS) out.push({ good: { id: 'consistent', title: 'You train regularly', detail: `You trained on ${active} of the last 7 days${streak >= 3 ? ` (${streak} days in a row)` : ''}.`, source: 'Games and training, last 7 days' } });
  else if (active <= T.ACTIVE_BAD_DAYS && hadBefore) out.push({ bad: { id: 'quiet', title: 'Training has gone quiet', detail: `You trained on ${active} of the last 7 days.`, source: 'Games and training, last 7 days' } });

  // 12. Daily plan finished (last 14 days).
  const plan = sumDays(f.days, addDays(today, -13), today);
  if (plan.sessions >= T.MIN_SESSIONS) {
    const r = pct(plan.sessionsDone, plan.sessions);
    const src = `Daily plan, last 14 days (${plan.sessions} planned days)`;
    if (r >= T.PLAN_GOOD_PCT) out.push({ good: { id: 'plan-good', title: 'You finish your daily plan', detail: `You finished ${plan.sessionsDone} of ${plan.sessions} planned days.`, source: src } });
    else if (r <= T.PLAN_BAD_PCT) out.push({ bad: { id: 'plan-bad', title: 'The daily plan often goes unfinished', detail: `You finished ${plan.sessionsDone} of ${plan.sessions} planned days.`, source: src } });
  }
  return out;
}

export function buildInsights(f: ProfileFacts): { goingWell: ProfileInsightList; needsWork: ProfileInsightList; } {
  const fired = rules(f);
  const good = fired.flatMap((r) => (r.good ? [r.good] : [])).slice(0, T.MAX_ITEMS);
  const bad = fired.flatMap((r) => (r.bad ? [r.bad] : [])).slice(0, T.MAX_ITEMS);
  const c = sumDays(f.days, addDays(f.today, -(T.ANALYSIS_DAYS - 1)), f.today);
  const thin = c.analysed < T.MIN_ANALYSED_GAMES && c.puzzles < T.MIN_PUZZLES;
  const need = Math.max(1, T.MIN_ANALYSED_GAMES - c.analysed);
  const list = (items: ProfileInsight[], nothing: string): ProfileInsightList => items.length
    ? { items, status: 'OK', message: null }
    : thin
      ? { items, status: 'NOT_ENOUGH', message: `Not enough games yet. Finish ${need} more ${need === 1 ? 'game' : 'games'} and this fills in.` }
      : { items, status: 'NOTHING', message: nothing };
  return {
    goingWell: list(good, 'Nothing stands out yet. Keep playing and training.'),
    needsWork: list(bad, 'Nothing stands out as a problem. Keep it up.'),
  };
}

// ---------------------------------------------------------------------------------------------------------------- dashboard
export function buildDashboard(range: ProfileRange, f: ProfileFacts, generatedAt: string): ProfileDashboard {
  const p = periodsFor(range, f.today);
  const week = sumDays(f.days, addDays(f.today, -6), f.today);
  const activeDays = f.activityDays.filter((d) => inRange(d, addDays(f.today, -6), f.today)).length;
  const ins = buildInsights(f);
  const items = rankMistakes(f.window);
  const analysed = sumDays(f.days, addDays(f.today, -(T.ANALYSIS_DAYS - 1)), f.today).analysed;
  const need = Math.max(1, T.MIN_ANALYSED_GAMES - analysed);
  return {
    range, generatedAt,
    hasData: f.activityDays.length > 0,
    header: {
      rating: f.rating.current, provisional: f.rating.provisional, streakDays: streakDays(f.activityDays, f.today),
      week: { games: week.games, minutes: Math.round(week.minutes), puzzles: week.puzzles, puzzleSuccessPct: week.puzzles >= T.MIN_PUZZLES_BUCKET ? pct(week.puzzlesOk, week.puzzles) : null, activeDays },
    },
    periods: p.names,
    metrics: [metricRating(f, p), metricAccuracy(f, p), metricPuzzles(f, p), metricCount(f, p, 'minutes'), metricCount(f, p, 'games')],
    mistakes: {
      items,
      status: items.length ? 'OK' : analysed < T.MIN_ANALYSED_GAMES ? 'NOT_ENOUGH' : 'NOTHING',
      message: items.length ? null : analysed < T.MIN_ANALYSED_GAMES
        ? `Not enough games yet. Finish ${need} more ${need === 1 ? 'game' : 'games'} and your repeated mistakes show up here.`
        : 'No mistake is repeating yet. Good.',
      source: `Game analysis and puzzles, last ${T.ANALYSIS_DAYS} days`,
    },
    goingWell: ins.goingWell, needsWork: ins.needsWork,
  };
}
