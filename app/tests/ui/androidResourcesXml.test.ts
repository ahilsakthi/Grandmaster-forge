// A malformed Android resource file (e.g. "--" inside an XML comment) breaks the whole APK build while every JS test
// still passes, so check each values/*.xml for the usual mistakes (full XML parsing is done by xmllint in CI/audits).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(process.cwd(), 'android/app/src/main/res/values');

describe('android resource XML', () => {
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.xml'))) {
    it(`${f} is well-formed (no "--" inside comments)`, () => {
      const xml = readFileSync(join(dir, f), 'utf8');
      for (const m of xml.matchAll(/<!--([\s\S]*?)-->/g)) expect(m[1]).not.toMatch(/--/);
      expect(xml.trimStart().startsWith('<?xml')).toBe(true);
    });
  }
});
