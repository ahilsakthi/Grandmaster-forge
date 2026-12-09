#!/usr/bin/env node
// CI gate: the BUILT APK must contain the bundled puzzle pack exactly as the manifest describes it.
// Why: v1.0.6 shipped with packs/puzzles.manifest.json pointing at puzzles.ndjson.gz while Android's asset merging had
// gunzipped and renamed the file to puzzles.ndjson, so every phone showed "Puzzles could not be prepared". No test
// looked inside the real APK. This script does: it reads the APK (a zip) with no external tools, then checks that
//   - assets/public/packs/puzzles.manifest.json exists and is valid JSON with a files[] list,
//   - EVERY file listed exists in assets/public/packs under exactly that path,
//   - each file's byte size and SHA-256 equal the manifest's.
// Usage: node tools/verify_apk_assets.mjs <apk> [--optional] [--dir assets/public/packs]
//   --optional: a build that bundles no pack at all (debug/preview APKs) passes when the manifest is absent. A manifest
//   that is present is ALWAYS fully checked. Release builds must NOT pass --optional.
// Exit 0 = ok, 1 = check failed, 2 = usage / unreadable APK.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

/** Reads a zip into Map<name, Buffer> using the central directory (stored and deflate entries). */
export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip/APK file (no end-of-central-directory record)');
  const total = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('corrupt zip central directory');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataStart, dataStart + csize);
    out.set(name, { method, raw });
  }
  return {
    names: () => [...out.keys()],
    has: (name) => out.has(name),
    read(name) {
      const e = out.get(name);
      if (!e) return null;
      if (e.method === 0) return Buffer.from(e.raw);
      if (e.method === 8) return inflateRawSync(e.raw);
      throw new Error(`unsupported zip compression method ${e.method} for ${name}`);
    },
  };
}

/** Returns { ok, errors[], checked[] }. */
export function verifyApkAssets(apkBuf, { optional = false, dir = 'assets/public/packs' } = {}) {
  const errors = [], checked = [];
  const zip = readZip(apkBuf);
  const manifestName = `${dir}/puzzles.manifest.json`;
  if (!zip.has(manifestName)) {
    if (optional) return { ok: true, errors, checked, note: 'no puzzle pack bundled in this APK (allowed with --optional)' };
    errors.push(`${manifestName} is missing from the APK`);
    return { ok: false, errors, checked };
  }
  let manifest;
  try { manifest = JSON.parse(zip.read(manifestName).toString('utf8')); } catch (e) { errors.push(`${manifestName} is not valid JSON: ${e.message}`); return { ok: false, errors, checked }; }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) { errors.push(`${manifestName} has no files[] list`); return { ok: false, errors, checked }; }
  for (const f of manifest.files) {
    const path = String(f?.path ?? '');
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(path)) { errors.push(`manifest lists an unusable file path "${path}"`); continue; }
    const entry = `${dir}/${path}`;
    const data = zip.read(entry);
    if (!data) {
      const near = zip.names().filter((n) => n.startsWith(`${dir}/`) && n !== manifestName);
      errors.push(`${entry} is listed in the manifest but MISSING from the APK (packs present: ${near.map((n) => n.slice(dir.length + 1)).join(', ') || 'none'})`);
      continue;
    }
    const sha = createHash('sha256').update(data).digest('hex');
    if (data.length !== f.bytes) errors.push(`${entry}: ${data.length} bytes in the APK, manifest says ${f.bytes}`);
    if (sha !== f.sha256) errors.push(`${entry}: SHA-256 in the APK is ${sha}, manifest says ${f.sha256}`);
    if (data.length === f.bytes && sha === f.sha256) checked.push(`${entry} ok (${data.length} bytes, sha256 ${sha.slice(0, 12)}...)`);
  }
  return { ok: errors.length === 0, errors, checked };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const apk = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--dir');
  const di = args.indexOf('--dir');
  if (!apk) { console.error('usage: node tools/verify_apk_assets.mjs <apk> [--optional] [--dir assets/public/packs]'); process.exit(2); }
  let res;
  try { res = verifyApkAssets(readFileSync(apk), { optional: args.includes('--optional'), dir: di >= 0 ? args[di + 1] : undefined }); }
  catch (e) { console.error(`::error::cannot read ${apk}: ${e.message}`); process.exit(2); }
  for (const c of res.checked) console.log(c);
  if (res.note) console.log(res.note);
  if (!res.ok) { for (const e of res.errors) console.error(`::error::APK asset check failed: ${e}`); process.exit(1); }
  console.log(`APK asset check passed for ${apk}`);
}
