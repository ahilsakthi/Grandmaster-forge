// Profile tab data (real build): SQL over tables that already exist (no schema change, no new table) -> ProfileFacts -> buildDashboard.
// Read-only. Nothing here touches the Lichess token, the network or an engine; it only summarises the player's own finished games,
// attempts and reviews. Rating is read through `status()` (the calibration status the Progress tab already uses).
import type { Db, TimeSource } from '../shared/platform';
import { STANDARD_START_SQL } from '../domain/startPosition';
import {
  addDays, buildDashboard, emptyWindow, PROFILE_THRESHOLDS as T, PUZZLE_THEME_NAMES, type DayFacts, type PhaseName, type ProfileFacts,
} from '../domain/profileDashboard';
import { moveAccuracy } from './realTraining';
import type { ProfileRange, ProfileService } from '../ui/services';

const json = <X>(t: unknown, fb: X): X => { try { return t == null ? fb : (JSON.parse(String(t)) as X); } catch { return fb; } };
/** How far back streaks and "was active before" look. */
const ACTIVITY_LOOKBACK_DAYS = 400;
/** Facts are collected for the two analysis windows (2 x 30 days) plus a day of slack; both trend views (<= 56 days) fit inside. */
const FACT_DAYS = 2 * T.ANALYSIS_DAYS;

const GAME_DAY = "substr(COALESCE(g.completed_at, g.started_at), 1, 10)";

export async function collectProfileFacts(db: Db, time: TimeSource, status: () => Promise<{ rating: number; provisional: boolean }>): Promise<ProfileFacts> {
  const today = time.nowIso().slice(0, 10);
  const since = addDays(today, -(FACT_DAYS - 1));
  const windowFrom = addDays(today, -(T.ANALYSIS_DAYS - 1));
  const days: Record<string, DayFacts> = {};
  const day = (d: string): DayFacts => (days[d] ??= {});
  const add = (d: string, k: keyof DayFacts, v: number) => { const f = day(d); f[k] = (f[k] ?? 0) + v; };
  const win = emptyWindow();
  const st = await status();

  // ---- finished games: counts per day, lost-on-time, opening leaks, move-15 position, conversion.
  const games = await db.all<{ d: string; result: string; color: string; term: string | null; analysis: string; eval15: number | null; opening: string | null; eco: string | null; std: number }>(
    `SELECT ${GAME_DAY} AS d, g.result, g.player_color AS color, g.termination_reason AS term, g.analysis_status AS analysis, g.eval_at_move_15 AS eval15,
            g.opening_name AS opening, g.eco_code AS eco, CASE WHEN ${STANDARD_START_SQL('g')} THEN 1 ELSE 0 END AS std
     FROM games g WHERE g.status = 'COMPLETED' AND ${GAME_DAY} >= ?`, [since]);
  const openings = new Map<string, { games: number; behind: number }>();
  for (const g of games) {
    add(g.d, 'games', 1);
    if (g.analysis === 'DONE') add(g.d, 'analysed', 1);
    if (g.d < windowFrom) continue;
    const lost = (g.color === 'WHITE' && g.result === '0-1') || (g.color === 'BLACK' && g.result === '1-0');
    const won = (g.color === 'WHITE' && g.result === '1-0') || (g.color === 'BLACK' && g.result === '0-1');
    if (lost && g.term === 'TIME_FORFEIT') win.lostOnTime++;
    if (g.analysis === 'DONE' && g.std === 1 && g.eval15 !== null) {
      win.eval15.n++; win.eval15.sum += g.eval15;
      if (g.eval15 >= T.AHEAD_PAWNS) { win.conversion.ahead++; if (won) win.conversion.won++; }
      const name = g.opening ?? g.eco;
      if (name) {
        const o = openings.get(name) ?? { games: 0, behind: 0 };
        o.games++; if (g.eval15 <= T.OPENING_BEHIND_PAWNS) o.behind++;
        openings.set(name, o);
      }
    }
  }
  win.openings = [...openings.entries()].map(([name, o]) => ({ name, ...o }));

  // ---- the player's own moves in analysed games: accuracy, costly moves, phases, motifs, speed.
  const moves = await db.all<{ d: string; phase: PhaseName | null; wpd: number; tier: string | null; flag: string; motifs: string | null }>(
    `SELECT ${GAME_DAY} AS d, m.phase, m.win_prob_drop AS wpd, m.mistake_tier AS tier, m.time_flag AS flag, a.tactical_motifs AS motifs
     FROM game_moves m JOIN games g ON g.id = m.game_id LEFT JOIN coaching_autopsies a ON a.game_move_id = m.id
     WHERE g.status = 'COMPLETED' AND g.analysis_status = 'DONE' AND m.side = g.player_color AND m.win_prob_drop IS NOT NULL AND ${GAME_DAY} >= ?`, [since]);
  for (const m of moves) {
    const acc = moveAccuracy(m.wpd);
    const costly = m.tier === 'MISTAKE' || m.tier === 'BLUNDER';
    add(m.d, 'accSum', acc); add(m.d, 'accN', 1);
    if (m.tier === 'BLUNDER') add(m.d, 'blunders', 1);
    if (costly) add(m.d, 'costly', 1);
    if (m.d < windowFrom) continue;
    if (m.phase) { const p = win.phases[m.phase]; p.moves++; p.accSum += acc; if (costly) p.costly++; }
    if (costly) {
      win.costlyMoves++;
      if (m.flag === 'IMPULSIVE_BLITZ') win.impulsiveCostly++;
      const motif = json<string[]>(m.motifs, [])[0];
      if (motif) win.motifs[motif] = (win.motifs[motif] ?? 0) + 1;
    }
  }

  // ---- thinking time on the player's own moves in in-app games (each move capped, so a phone left open does not count as study).
  const gameTime = await db.all<{ d: string; ms: number }>(
    `SELECT ${GAME_DAY} AS d, SUM(MIN(m.time_spent_ms, ${T.MAX_ITEM_MS})) AS ms FROM game_moves m JOIN games g ON g.id = m.game_id
     WHERE g.status = 'COMPLETED' AND g.source LIKE 'IN_APP_%' AND m.side = g.player_color AND m.time_spent_ms IS NOT NULL AND ${GAME_DAY} >= ? GROUP BY d`, [since]);
  for (const r of gameTime) add(r.d, 'minutes', Number(r.ms ?? 0) / 60_000);

  // ---- puzzles (ladder / warm-up / motif / failed-set, plus Woodpecker). Level-check puzzles are not counted: they are chosen to be hard.
  const puzzleSql = (table: string, ts: string, ok: string, extra = '') =>
    `SELECT substr(${ts}, 1, 10) AS d, COUNT(*) AS n, SUM(${ok}) AS ok, SUM(MIN(time_spent_ms, ${T.MAX_ITEM_MS})) AS ms FROM ${table} WHERE ${ts} >= ? ${extra} GROUP BY d`;
  type Agg = { d: string; n: number; ok: number | null; ms: number | null };
  const fold = (rows: Agg[], counts: { n: keyof DayFacts; ok: keyof DayFacts } | null) => {
    for (const r of rows) {
      add(r.d, 'minutes', Number(r.ms ?? 0) / 60_000);
      if (counts) { add(r.d, counts.n, Number(r.n)); add(r.d, counts.ok, Number(r.ok ?? 0)); }
    }
  };
  fold(await db.all<Agg>(puzzleSql('puzzle_attempts', 'attempted_at', 'is_correct', "AND mode != 'CALIBRATION'"), [since]), { n: 'puzzles', ok: 'puzzlesOk' });
  fold(await db.all<Agg>(puzzleSql('woodpecker_attempts', 'attempted_at', 'is_correct'), [since]), { n: 'puzzles', ok: 'puzzlesOk' });
  fold(await db.all<Agg>(puzzleSql('journal_attempts', 'attempted_at', 'is_clean'), [since]), { n: 'journalN', ok: 'journalOk' });
  fold(await db.all<Agg>(puzzleSql('middlegame_attempts', 'created_at', 'is_passed'), [since]), null);

  // ---- opening-line reviews answered right first time.
  for (const r of await db.all<{ d: string; n: number; ok: number | null }>(
    'SELECT substr(reviewed_at, 1, 10) AS d, COUNT(*) AS n, SUM(is_correct) AS ok FROM srs_review_log WHERE was_first_try = 1 AND reviewed_at >= ? GROUP BY d', [since])) {
    add(r.d, 'srsN', Number(r.n)); add(r.d, 'srsOk', Number(r.ok ?? 0));
  }

  // ---- daily plan: planned days and finished days.
  for (const r of await db.all<{ d: string; done: number }>('SELECT session_date AS d, completed AS done FROM training_sessions WHERE session_date >= ?', [since])) {
    add(r.d, 'sessions', 1); if (r.done === 1) add(r.d, 'sessionsDone', 1);
  }

  // ---- missed puzzle themes (window): only plain, named tactic themes.
  const missed = [
    ...(await db.all<{ themes: string }>(
      `SELECT p.themes FROM puzzle_attempts a JOIN puzzles p ON p.puzzle_id = a.puzzle_id WHERE a.is_correct = 0 AND a.mode != 'CALIBRATION' AND a.attempted_at >= ?`, [windowFrom])),
    ...(await db.all<{ themes: string }>(
      'SELECT p.themes FROM woodpecker_attempts a JOIN puzzles p ON p.puzzle_id = a.puzzle_id WHERE a.is_correct = 0 AND a.attempted_at >= ?', [windowFrom])),
  ];
  for (const r of missed) {
    for (const t of json<string[]>(r.themes, [])) {
      const name = PUZZLE_THEME_NAMES[t];
      if (name) win.puzzleMisses[name] = (win.puzzleMisses[name] ?? 0) + 1;
    }
  }

  // ---- activity days (long look-back: streaks) and the stored app rating history.
  const act = await db.all<{ d: string }>(
    `SELECT d FROM (
       SELECT substr(COALESCE(completed_at, started_at), 1, 10) AS d FROM games WHERE status = 'COMPLETED'
       UNION SELECT substr(attempted_at, 1, 10) FROM puzzle_attempts
       UNION SELECT substr(attempted_at, 1, 10) FROM woodpecker_attempts
       UNION SELECT substr(attempted_at, 1, 10) FROM journal_attempts
       UNION SELECT substr(created_at, 1, 10) FROM middlegame_attempts
       UNION SELECT substr(reviewed_at, 1, 10) FROM srs_review_log
     ) WHERE d >= ? AND d <= ? ORDER BY d`, [addDays(today, -ACTIVITY_LOOKBACK_DAYS), today]);
  const hist = await db.all<{ d: string; rating: number }>("SELECT substr(recorded_at, 1, 10) AS d, rating FROM rating_history WHERE source = 'APP_CALIBRATED' ORDER BY recorded_at, rowid");

  return {
    today, rating: { current: st.rating, provisional: st.provisional }, ratingHistory: hist.map((h) => ({ day: h.d, rating: h.rating })),
    activityDays: act.map((a) => a.d), days, window: win,
  };
}

export function createRealProfile(d: { db: Db; time: TimeSource; status: () => Promise<{ rating: number; provisional: boolean }> }): ProfileService {
  return {
    async getDashboard(range: ProfileRange) {
      return buildDashboard(range, await collectProfileFacts(d.db, d.time, d.status), d.time.nowIso());
    },
  };
}
