// SQL aggregation of the Profile dashboard against the real schema (sql.js), with a seeded fixture.
import { describe, expect, it } from 'vitest';
import { freshDb } from '../shared/testDb';
import { FakeTime, insertPuzzle } from '../training/helpers';
import { collectProfileFacts, createRealProfile } from '../../src/integration/realProfile';
import { moveAccuracy } from '../../src/integration/realTraining';
import type { Db } from '../../src/shared/platform';

const NOW = '2026-12-09T10:00:00.000Z';
const STD = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const status = async () => ({ rating: 1640, provisional: false });

interface G { id: string; at: string; color?: 'WHITE' | 'BLACK'; result: string; term?: string; source?: string; eval15?: number | null; opening?: string | null; fen?: string; analysis?: string; state?: string }
async function game(db: Db, g: G) {
  await db.run(
    `INSERT INTO games (id, source, player_color, opponent_name, time_control_initial_sec, time_control_increment_sec, starting_fen, current_fen, white_clock_ms, black_clock_ms,
       status, result, termination_reason, eval_at_move_15, opening_name, analysis_status, started_at, completed_at)
     VALUES (?, ?, ?, 'Opp', 900, 10, ?, 'x', 0, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [g.id, g.source ?? 'IN_APP_SPARRING', g.color ?? 'WHITE', g.fen ?? STD, g.state ?? 'COMPLETED', g.result, g.term ?? null, g.eval15 ?? null, g.opening ?? null,
      g.analysis ?? 'DONE', g.at, g.at]);
}
let mv = 0;
async function move(db: Db, gameId: string, side: 'WHITE' | 'BLACK', p: { wpd: number | null; tier?: string; phase?: string; flag?: string; ms?: number | null }) {
  mv++;
  await db.run(
    `INSERT INTO game_moves (id, game_id, ply, side, fen_before, fen_after, uci, san, win_prob_drop, mistake_tier, phase, time_flag, time_spent_ms)
     VALUES (?, ?, ?, ?, 'f', 'f', 'a1a2', 'Ra2', ?, ?, ?, ?, ?)`,
    [`m${mv}`, gameId, mv, side, p.wpd, p.tier ?? null, p.phase ?? null, p.flag ?? 'NORMAL', p.ms === undefined ? 30_000 : p.ms]);
  return `m${mv}`;
}
async function autopsy(db: Db, moveId: string, motifs: string[]) {
  await db.run(
    `INSERT INTO coaching_autopsies (id, game_move_id, tactical_motifs, fact_sheet, layer1_tactical_refutation, layer2_positional_cause, layer3_missed_prophylaxis, layer4_superior_plan, template_ids, generation_source)
     VALUES (?, ?, ?, '{}', 'a', 'b', 'c', 'd', '[]', 'DETERMINISTIC_TEMPLATE')`, [`a-${moveId}`, moveId, JSON.stringify(motifs)]);
}

async function seed(db: Db) {
  await insertPuzzle(db, { id: 'pz1', rating: 1500, themes: ['fork', 'middlegame', 'short'] });
  await insertPuzzle(db, { id: 'pz2', rating: 1500, themes: ['pin'] });
  // G1: today-1, WHITE win, standard start, +1.5 at move 15 (ahead, won). Player moves: one 0-drop, one mistake (fork), one blunder (hanging); opponent move ignored.
  await game(db, { id: 'g1', at: '2026-12-08T09:00:00.000Z', result: '1-0', eval15: 1.5, opening: 'Italian Game' });
  await move(db, 'g1', 'WHITE', { wpd: 0, tier: 'BEST', phase: 'OPENING', ms: 60_000 });
  const m2 = await move(db, 'g1', 'BLACK', { wpd: 40, tier: 'BLUNDER', phase: 'OPENING' }); // opponent: must not count
  const m3 = await move(db, 'g1', 'WHITE', { wpd: 15, tier: 'MISTAKE', phase: 'MIDDLEGAME', flag: 'IMPULSIVE_BLITZ', ms: 2_000 });
  const m4 = await move(db, 'g1', 'WHITE', { wpd: 30, tier: 'BLUNDER', phase: 'MIDDLEGAME', ms: 900_000 }); // capped at 10 min
  await autopsy(db, m3, ['FORK', 'PIN']);
  await autopsy(db, m4, ['HANGING_PIECE']);
  await autopsy(db, m2, ['FORK']);
  // G2: today-1 (same day), BLACK draw, +1.2 at move 15 (ahead, not won), Sicilian; analysis still PENDING -> counts as a game, not as accuracy.
  await game(db, { id: 'g2', at: '2026-12-08T18:00:00.000Z', color: 'BLACK', result: '1/2-1/2', eval15: 1.2, opening: 'Sicilian Defense', analysis: 'PENDING' });
  await move(db, 'g2', 'BLACK', { wpd: 5, phase: 'OPENING' });
  // G3: today-3, WHITE lost on time, -1.0 at move 15, Sicilian.
  await game(db, { id: 'g3', at: '2026-12-06T09:00:00.000Z', result: '0-1', term: 'TIME_FORFEIT', eval15: -1.0, opening: 'Sicilian Defense' });
  await move(db, 'g3', 'WHITE', { wpd: 10, tier: 'MISTAKE', phase: 'ENDGAME' });
  // G4: previous period (today-9), imported Lichess game (not in-app: thinking time not counted), BLACK win, eval -0.8 (behind).
  await game(db, { id: 'g4', at: '2026-11-30T09:00:00.000Z', color: 'BLACK', result: '0-1', source: 'LICHESS_IMPORT', eval15: -0.8, opening: 'Sicilian Defense' });
  await move(db, 'g4', 'BLACK', { wpd: 0, phase: 'OPENING', ms: 120_000 });
  // G5: set-up position (not the standard start): counts as a game but never in move-15 numbers.
  await game(db, { id: 'g5', at: '2026-12-07T09:00:00.000Z', result: '1-0', eval15: 3.0, opening: 'Bridge', fen: '8/8/8/4k3/8/8/4K3/8 w - - 0 1', source: 'IN_APP_BRIDGE' });
  // Excluded: not finished, and a very old game (only an activity day).
  await game(db, { id: 'g6', at: '2026-12-08T11:00:00.000Z', result: '*', state: 'ABORTED_SYSTEM' });
  await game(db, { id: 'g7', at: '2026-01-05T09:00:00.000Z', result: '1-0', eval15: 2 });

  // Puzzles: today 3 right + 2 wrong (one fork, one pin); a Level-check (calibration) attempt is ignored.
  const pa = (id: string, pz: string, mode: string, ok: number, ms: number, at: string) =>
    db.run('INSERT INTO puzzle_attempts (id, puzzle_id, mode, submitted_moves, is_correct, time_spent_ms, attempted_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, pz, mode, '[]', ok, ms, at]);
  await pa('a1', 'pz1', 'LADDER', 1, 30_000, '2026-12-09T08:00:00.000Z');
  await pa('a2', 'pz1', 'LADDER', 1, 30_000, '2026-12-09T08:01:00.000Z');
  await pa('a3', 'pz1', 'WARMUP', 1, 30_000, '2026-12-09T08:02:00.000Z');
  await pa('a4', 'pz1', 'LADDER', 0, 30_000, '2026-12-09T08:03:00.000Z');
  await pa('a5', 'pz2', 'LADDER', 0, 30_000, '2026-12-09T08:04:00.000Z');
  await pa('a6', 'pz1', 'CALIBRATION', 0, 600_000, '2026-12-09T08:05:00.000Z');
  // Journal and middlegame attempts, SRS reviews, plan sessions.
  await db.run("INSERT INTO mistake_journal (id, fen, player_color, mistake_tier, best_line_uci) VALUES ('j1', 'f', 'WHITE', 'BLUNDER', '[\"a1a2\"]')");
  await db.run("INSERT INTO journal_attempts (id, journal_id, submitted_moves, is_clean, time_spent_ms, attempted_at) VALUES ('ja1', 'j1', '[]', 1, 20000, '2026-12-09T09:00:00.000Z')");
  await db.run("INSERT INTO journal_attempts (id, journal_id, submitted_moves, is_clean, time_spent_ms, attempted_at) VALUES ('ja2', 'j1', '[]', 0, 20000, '2026-12-09T09:01:00.000Z')");
  await db.run("INSERT INTO repertoires (id, name, color, coverage, arsenal_type) VALUES ('r', 'R', 'WHITE', 'WHITE_ALL', 'CLASSICAL_PRIMARY')");
  await db.run("INSERT INTO repertoire_nodes (id, repertoire_id, fen_before, fen_after, uci, san, ply, is_player_move) VALUES ('n', 'r', 'f', 'f', 'e2e4', 'e4', 1, 1)");
  const srs = (id: string, ok: number, first: number, at: string) =>
    db.run('INSERT INTO srs_review_log (id, repertoire_node_id, reviewed_at, played_uci, is_correct, was_first_try, interval_before_days, interval_after_days, next_review_at) VALUES (?, ?, ?, ?, ?, ?, 1, 2, ?)', [id, 'n', at, 'e2e4', ok, first, at]);
  await srs('s1', 1, 1, '2026-12-05T09:00:00.000Z');
  await srs('s2', 0, 1, '2026-12-05T09:01:00.000Z');
  await srs('s3', 0, 0, '2026-12-05T09:02:00.000Z'); // a retry, not first try: ignored
  await db.run("INSERT INTO training_sessions (id, session_date, items, completed) VALUES ('t1', '2026-12-08', '[]', 1)");
  await db.run("INSERT INTO training_sessions (id, session_date, items, completed) VALUES ('t2', '2026-12-09', '[]', 0)");
  await db.run("INSERT INTO rating_history (id, source, rating, recorded_at) VALUES ('rh1', 'APP_CALIBRATED', 1608, '2026-11-01T10:00:00.000Z')");
  await db.run("INSERT INTO rating_history (id, source, rating, recorded_at) VALUES ('rh2', 'APP_CALIBRATED', 1640, '2026-12-03T10:00:00.000Z')");
  await db.run("INSERT INTO rating_history (id, source, rating, recorded_at) VALUES ('rh3', 'LICHESS_RAPID', 1700, '2026-12-04T10:00:00.000Z')"); // other source: ignored
}

describe('collectProfileFacts (SQL)', () => {
  it('aggregates games, moves, attempts, reviews and ratings from the real schema', async () => {
    const db = await freshDb();
    await seed(db);
    const f = await collectProfileFacts(db, new FakeTime(Date.parse(NOW)), status);
    expect(f.today).toBe('2026-12-09');
    expect(f.rating).toEqual({ current: 1640, provisional: false });
    expect(f.ratingHistory).toEqual([{ day: '2026-11-01', rating: 1608 }, { day: '2026-12-03', rating: 1640 }]);

    // games per day: g1+g2 on 12-08, g3 on 12-06, g4 on 11-30, g5 on 12-07; the aborted game and the January game are not in the 60-day days.
    expect(f.days['2026-12-08']).toMatchObject({ games: 2, analysed: 1 });
    expect(f.days['2026-12-06']).toMatchObject({ games: 1, analysed: 1 });
    expect(f.days['2026-11-30']).toMatchObject({ games: 1 });
    expect(f.days['2026-12-07']).toMatchObject({ games: 1 });
    expect(f.days['2026-01-05']).toBeUndefined();

    // accuracy: only the player's own analysed moves (the opponent's blunder and g2's pending analysis are excluded).
    const acc = (w: number) => moveAccuracy(w);
    const d8 = f.days['2026-12-08']!;
    expect(d8.accN).toBe(3);
    expect(d8.accSum).toBeCloseTo(acc(0) + acc(15) + acc(30), 6);
    expect(d8.costly).toBe(2); expect(d8.blunders).toBe(1);
    expect(f.days['2026-12-06']).toMatchObject({ accN: 1, costly: 1 }); expect(f.days['2026-12-06']!.blunders ?? 0).toBe(0);

    // minutes: in-app games only, the player's own moves, each capped at 10 min (g1: 60 s + 2 s + 600 s; g2: 30 s); puzzles + journal on the 9th.
    expect(d8.minutes).toBeCloseTo((60 + 2 + 600 + 30) / 60, 6);
    expect(f.days['2026-12-06']!.minutes).toBeCloseTo(30 / 60, 6);
    expect(f.days['2026-11-30']!.minutes ?? 0).toBe(0); // imported game: no thinking time counted
    const d9 = f.days['2026-12-09']!;
    expect(d9.puzzles).toBe(5); expect(d9.puzzlesOk).toBe(3); // calibration attempt ignored
    expect(d9.minutes).toBeCloseTo((5 * 30 + 2 * 20) / 60, 6);
    expect(d9).toMatchObject({ journalN: 2, journalOk: 1, sessions: 1 }); expect(d9.sessionsDone ?? 0).toBe(0);
    expect(f.days['2026-12-05']).toMatchObject({ srsN: 2, srsOk: 1 }); // first-try answers only
    expect(f.days['2026-12-08']).toMatchObject({ sessions: 1, sessionsDone: 1 });

    // window facts
    const w = f.window;
    expect(w.phases.MIDDLEGAME).toMatchObject({ moves: 2, costly: 2 });
    expect(w.phases.OPENING.moves).toBe(2); // g1 move 1 + g4 move 1; g2 (pending) excluded
    expect(w.phases.ENDGAME).toMatchObject({ moves: 1, costly: 1 });
    expect(w.costlyMoves).toBe(3); expect(w.impulsiveCostly).toBe(1);
    expect(w.motifs).toEqual({ FORK: 1, HANGING_PIECE: 1 }); // first motif of each costly player move; the opponent's autopsy is ignored
    expect(w.lostOnTime).toBe(1);
    expect(w.eval15.n).toBe(3); // g1, g3, g4 (g2 pending, g5 set-up position, g7 too old)
    expect(w.eval15.sum).toBeCloseTo(1.5 - 1.0 - 0.8, 9);
    expect(w.conversion).toEqual({ ahead: 1, won: 1 }); // g2 is not analysed yet, so it is not counted
    expect(w.openings).toEqual(expect.arrayContaining([{ name: 'Italian Game', games: 1, behind: 0 }, { name: 'Sicilian Defense', games: 2, behind: 2 }]));
    expect(w.puzzleMisses).toEqual({ forks: 1, pins: 1 }); // plain names only; 'middlegame' / 'short' ignored; calibration ignored

    // activity days include the old January game and every training day
    expect(f.activityDays).toEqual(expect.arrayContaining(['2026-12-09', '2026-12-08', '2026-12-05']));
  });

  it('is read-only: running it changes no row', async () => {
    const db = await freshDb();
    await seed(db);
    const count = async () => (await db.all<{ c: number }>("SELECT (SELECT COUNT(*) FROM games) + (SELECT COUNT(*) FROM game_moves) + (SELECT COUNT(*) FROM puzzle_attempts) + (SELECT COUNT(*) FROM audit_log) AS c"))[0]!.c;
    const before = await count();
    await createRealProfile({ db, time: new FakeTime(Date.parse(NOW)), status }).getDashboard('MONTH');
    expect(await count()).toBe(before);
  });
});

describe('createRealProfile', () => {
  it('a fresh database is a brand-new player: no data, rating from the status, honest empty cards', async () => {
    const db = await freshDb();
    const d = await createRealProfile({ db, time: new FakeTime(Date.parse(NOW)), status: async () => ({ rating: 1608, provisional: true }) }).getDashboard('WEEK');
    expect(d.hasData).toBe(false);
    expect(d.header).toMatchObject({ rating: 1608, provisional: true, streakDays: 0 });
    expect(d.goingWell.status).toBe('NOT_ENOUGH');
    expect(d.needsWork.status).toBe('NOT_ENOUGH');
    expect(d.mistakes.status).toBe('NOT_ENOUGH');
    expect(d.metrics.map((m) => m.id)).toEqual(['rating', 'accuracy', 'puzzles', 'minutes', 'games']);
  });

  it('the seeded fixture produces the week and month dashboards (deltas, ranked mistakes)', async () => {
    const db = await freshDb();
    await seed(db);
    const svc = createRealProfile({ db, time: new FakeTime(Date.parse(NOW)), status });
    const wk = await svc.getDashboard('WEEK');
    expect(wk.hasData).toBe(true);
    expect(wk.header.streakDays).toBe(5); // 12-09 back to 12-05 each have a game or training
    expect(wk.metrics.find((m) => m.id === 'games')).toMatchObject({ current: 4, previous: 1, delta: 3 });
    expect(wk.metrics.find((m) => m.id === 'rating')).toMatchObject({ current: 1640, previous: 1608, delta: 32 });
    expect(wk.mistakes.items.map((x) => x.id)).toEqual(expect.arrayContaining(['opening-Sicilian Defense']));
    const mo = await svc.getDashboard('MONTH');
    expect(mo.metrics.every((m) => m.buckets.length === 4)).toBe(true);
    expect(mo.periods.current).toBe('Last 4 weeks');
  });
});
