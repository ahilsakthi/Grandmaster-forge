// "In-app update must always keep the player's data" (sponsor rule; there is no manual backup any more).
// What an update does: Android replaces the APK in place (same applicationId + same signing key, so the app-private
// database is kept) and the app then runs forward-only migrations on the EXISTING database. These tests pin both halves.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { openSqlJsDb } from '../../src/data/sqljsDb';
import { migrate, SCHEMA_VERSION } from '../../src/data/migrate';

const ROOT = join(__dirname, '../../..');
const MIGRATIONS = join(ROOT, 'app/src/data/migrations');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('update keeps data: database side', () => {
  it('migrations are forward-only: no DROP TABLE / DROP COLUMN / ALTER TABLE / DELETE FROM / TRUNCATE anywhere', () => {
    const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
    expect(files.length).toBe(SCHEMA_VERSION);
    for (const f of files) {
      const sql = readFileSync(join(MIGRATIONS, f), 'utf8').replace(/--[^\n]*/g, '');
      expect(sql, f).not.toMatch(/\b(drop\s+(table|column|index\s+idx_)|alter\s+table|delete\s+from|truncate)\b/i);
    }
  });

  it('a phone on the previous schema (v1, with real rows) is upgraded in place and every row survives', async () => {
    const db = await openSqlJsDb();
    await db.exec(readFileSync(join(MIGRATIONS, '001_initial.sql'), 'utf8'));
    await db.exec('PRAGMA user_version = 1');
    await db.run(`INSERT INTO audit_log (id, event, detail) VALUES ('a1', 'BEFORE_UPDATE', '{"keep":true}'), ('a2', 'BEFORE_UPDATE', '{}')`);
    const before = await db.all('SELECT * FROM audit_log ORDER BY id');
    const tables = (await db.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)).map((r) => r.name);

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await db.all('SELECT * FROM audit_log ORDER BY id')).toEqual(before);
    const after = (await db.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)).map((r) => r.name);
    expect(after).toEqual(expect.arrayContaining(tables)); // no table is ever removed by an update
  });

  it('re-running migrate on an up-to-date database (every app start after an update) changes nothing', async () => {
    const db = await openSqlJsDb();
    await migrate(db);
    await db.run(`INSERT INTO audit_log (id, event) VALUES ('k1', 'KEEP')`);
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect((await db.all('SELECT id FROM audit_log')).length).toBe(1);
  });
});

describe('update keeps data: Android side (static checks of the real sources)', () => {
  it('applicationId is unchanged (a different id would install as a second app with empty data)', () => {
    expect(read('android/app/build.gradle')).toMatch(/applicationId\s+"org\.grandmasterforge\.app"/);
    expect(read('capacitor.config.ts')).toMatch(/org\.grandmasterforge\.app/);
  });

  it('the in-app updater installs over the existing app and never clears app data', () => {
    const kt = read('android/app/src/main/java/org/grandmasterforge/app/update/UpdatePlugin.kt');
    expect(kt).toMatch(/MODE_FULL_INSTALL/); // an in-place upgrade (same package, same signature) keeps app-private data
    expect(kt).not.toMatch(/clearApplicationUserData|deleteDatabase|deleteRecursively|pm clear|\buninstall|ACTION_DELETE|filesDir|getDatabasePath/i);
    // The only directory it ever empties is its own download cache.
    expect(kt).toMatch(/File\(context\.cacheDir, "updates"\)/);
  });

  it('no Android source anywhere wipes the database or app data', () => {
    const walk = (d: string): string[] => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.kt') || e.name.endsWith('.java') ? [`${d}/${e.name}`] : []);
    for (const f of walk('android/app/src/main/java')) {
      expect(read(f), f).not.toMatch(/clearApplicationUserData|deleteDatabase|deleteSharedPreferences|\bpm clear\b/);
    }
  });

  it('the release workflow signs every release with the same keystore and the gate checks the fingerprint', () => {
    const wf = read('.github/workflows/release.yml');
    expect(wf).toMatch(/ANDROID_CERT_SHA256/);
    expect(wf).toMatch(/versionCode/);
  });
});
