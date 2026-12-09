// Gate that looks INSIDE a built APK (zip): the bundled puzzle pack must be present exactly as the manifest says.
// Regression for v1.0.6: Android's asset merging turned puzzles.ndjson.gz into plain puzzles.ndjson and no test noticed.
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { deflateRawSync, gzipSync, crc32 } from 'node:zlib';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
// @ts-expect-error plain .mjs tool without types
import { verifyApkAssets } from '../../../tools/verify_apk_assets.mjs';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** Minimal zip writer (deflate) for synthetic APKs. */
function zip(files: Record<string, Buffer | string>): Buffer {
  const parts: Buffer[] = []; const central: Buffer[] = []; let off = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content); const comp = deflateRawSync(data); const nm = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc32(data) >>> 0, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc32(data) >>> 0, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nm, comp); central.push(ch, nm); off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

const ndjson = Buffer.from('["a1","8/8/8/8/8/8/8/K6k w - - 0 1","a1a2 h1h2",1500,1,2,3,"t","o",""]\n');
const gz = gzipSync(ndjson);
const manifestFor = (path: string, data: Buffer) => JSON.stringify({ files: [{ path, role: 'ndjson-gz', sha256: sha(data), bytes: data.length }] });
const P = 'assets/public/packs/';

describe('verify_apk_assets', () => {
  it('passes when every manifest file is present with the exact size and SHA-256', () => {
    const apk = zip({ 'classes.dex': 'x', [`${P}puzzles.manifest.json`]: manifestFor('puzzles.ndjson.gzpack', gz), [`${P}puzzles.ndjson.gzpack`]: gz });
    const r = verifyApkAssets(apk);
    expect(r.errors).toEqual([]); expect(r.ok).toBe(true); expect(r.checked).toHaveLength(1);
  });

  it('FAILS the v1.0.6 situation: manifest names .gz but the build left a gunzipped, renamed file', () => {
    const apk = zip({ [`${P}puzzles.manifest.json`]: manifestFor('puzzles.ndjson.gz', gz), [`${P}puzzles.ndjson`]: ndjson });
    const r = verifyApkAssets(apk);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/puzzles\.ndjson\.gz is listed in the manifest but MISSING.*puzzles\.ndjson/);
  });

  it('fails on a wrong hash, a wrong size, a missing manifest and an invalid manifest', () => {
    const tampered = Buffer.from(gz); tampered[tampered.length - 9]! ^= 0xff;
    const bad = verifyApkAssets(zip({ [`${P}puzzles.manifest.json`]: manifestFor('p.gzpack', gz), [`${P}p.gzpack`]: tampered }));
    expect(bad.ok).toBe(false); expect(bad.errors.join()).toMatch(/SHA-256/);
    const m = JSON.parse(manifestFor('p.gzpack', gz)); m.files[0].bytes += 1;
    expect(verifyApkAssets(zip({ [`${P}puzzles.manifest.json`]: JSON.stringify(m), [`${P}p.gzpack`]: gz })).errors.join()).toMatch(/bytes/);
    expect(verifyApkAssets(zip({ 'a.txt': 'x' })).ok).toBe(false);
    expect(verifyApkAssets(zip({ [`${P}puzzles.manifest.json`]: '{nope' })).ok).toBe(false);
    expect(verifyApkAssets(zip({ [`${P}puzzles.manifest.json`]: '{"files":[]}' })).ok).toBe(false);
    expect(verifyApkAssets(zip({ [`${P}puzzles.manifest.json`]: JSON.stringify({ files: [{ path: '../x', sha256: 'a', bytes: 1 }] }) })).ok).toBe(false);
  });

  it('--optional lets a build with no pack at all pass, but a present manifest is still fully checked', () => {
    expect(verifyApkAssets(zip({ 'a.txt': 'x' }), { optional: true }).ok).toBe(true);
    expect(verifyApkAssets(zip({ [`${P}puzzles.manifest.json`]: manifestFor('x.gzpack', gz) }), { optional: true }).ok).toBe(false);
  });

  it('command line: exit 0 for a good APK, 1 for the broken one, 2 for a non-zip', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gmf-apk-'));
    const good = join(dir, 'good.apk'), badp = join(dir, 'bad.apk'), junk = join(dir, 'junk.apk');
    writeFileSync(good, zip({ [`${P}puzzles.manifest.json`]: manifestFor('puzzles.ndjson.gzpack', gz), [`${P}puzzles.ndjson.gzpack`]: gz }));
    writeFileSync(badp, zip({ [`${P}puzzles.manifest.json`]: manifestFor('puzzles.ndjson.gz', gz), [`${P}puzzles.ndjson`]: ndjson }));
    writeFileSync(junk, 'not a zip');
    const run = (f: string, ...a: string[]) => spawnSync(process.execPath, ['tools/verify_apk_assets.mjs', f, ...a], { encoding: 'utf8' }).status;
    expect([run(good), run(badp), run(badp, '--optional'), run(junk)]).toEqual([0, 1, 1, 2]);
    expect(readFileSync(good).length).toBeGreaterThan(0);
  });
});
