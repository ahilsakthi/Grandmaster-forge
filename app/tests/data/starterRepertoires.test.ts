import { openSqlJsDb } from '../../src/data/sqljsDb';
import { migrate } from '../../src/data/migrate';
import { seedContent, seedStarterRepertoires, STARTER_SLOTS } from '../../src/data/seedContent';
import { listRepertoires, getRepertoireNodes } from '../../src/domain/srsScheduler';
import { FakeTime } from './helpers';

describe('starter repertoires (PM-23)', () => {
  it('fills all 8 My-openings slots from the verified briefings, with real player cards and briefings', async () => {
    const db = await openSqlJsDb(); await migrate(db);
    const time = new FakeTime();
    const report = await seedContent(db, { time });
    expect(report.starterRepertoires).toBe(Object.keys(STARTER_SLOTS).length);
    const reps = await listRepertoires(db);
    const slots = new Set(reps.map((r) => `${r.color}/${r.arsenal_type}`));
    expect(slots.size).toBe(8); // 2 colours x 4 types: no empty slot
    for (const r of reps) {
      const nodes = await getRepertoireNodes(db, r.id);
      expect(nodes.filter((n) => n.is_player_move === 1).length).toBeGreaterThanOrEqual(3);
      expect(nodes[0]!.fen_before).toContain('rnbqkbnr/pppppppp'); // every line starts from the initial position
    }
    const withBrief = await db.get<{ c: number }>("SELECT COUNT(*) AS c FROM repertoire_nodes WHERE concept_briefing LIKE '%source_content_id%'");
    expect(Number(withBrief?.c)).toBeGreaterThan(0);
  }, 60000);

  it('runs once: a second seed creates nothing', async () => {
    const db = await openSqlJsDb(); await migrate(db);
    const time = new FakeTime();
    await seedContent(db, { time });
    expect((await seedContent(db, { time })).starterRepertoires).toBe(0);
    expect(await seedStarterRepertoires(db, { time })).toBe(0);
    expect((await listRepertoires(db)).length).toBe(Object.keys(STARTER_SLOTS).length);
  }, 60000);

  it('an existing install is marked done, so deleting all its sets later does not bring starters back', async () => {
    const db = await openSqlJsDb(); await migrate(db);
    const time = new FakeTime();
    await seedContent(db, { time, starterRepertoires: false } as never);
    await db.run("INSERT INTO repertoires (id, name, color, coverage, arsenal_type, created_at) VALUES ('r1','Mine','WHITE','WHITE_ALL','CLASSICAL_PRIMARY',?)", [time.nowIso()]);
    expect(await seedStarterRepertoires(db, { time })).toBe(0);
    await db.run('DELETE FROM repertoires');
    expect(await seedStarterRepertoires(db, { time })).toBe(0);
    expect((await listRepertoires(db)).length).toBe(0);
  }, 60000);
});
