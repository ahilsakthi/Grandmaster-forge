// Chess Claude orange theme: WCAG contrast for the colour-token pairs in app/src/styles.css (light + dark), and
// consistency with the Android colours. Text pairs need >= 4.5:1, graphics/chart marks >= 3:1.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../..');
const css = readFileSync(resolve(ROOT, 'app/src/styles.css'), 'utf8');

function tokens(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)) out[m[1]!] = m[2]!.toLowerCase();
  return out;
}
const lightBlock = css.slice(css.indexOf(':root {'), css.indexOf('@media (prefers-color-scheme: dark)'));
const mediaStart = css.indexOf('@media (prefers-color-scheme: dark)');
const mediaDarkBlock = css.slice(mediaStart, css.indexOf(":root[data-theme='dark']"));
const forcedDarkBlock = css.slice(css.indexOf(":root[data-theme='dark']"), css.indexOf('* { box-sizing'));
const LIGHT = tokens(lightBlock);
const DARK = tokens(forcedDarkBlock);

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export function ratio(a: string, b: string): number {
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  const h = d === 0 ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

const WHITE = '#ffffff';
const PAIRS: Array<[string, string, number]> = [
  ['text', 'bg', 4.5], ['text', 'surface', 4.5], ['text', 'surface-2', 4.5],
  ['muted', 'bg', 4.5], ['muted', 'surface', 4.5], ['muted', 'surface-2', 4.5],
  ['primary-text', 'primary', 4.5], ['primary-text', 'primary-hover', 4.5],
  ['primary', 'bg', 4.5], ['primary', 'surface', 4.5], // links, active tab label, back link on the page
  ['primary', 'surface-2', 3], // focus ring / selected chip outline (graphics)
  ['danger', 'bg', 4.5], ['danger', 'surface', 4.5], ['danger', 'bad-bg', 4.5], ['on-danger', 'danger', 4.5],
  ['ok', 'bg', 4.5], ['ok', 'surface', 4.5], ['ok', 'ok-bg', 4.5],
  ['warn', 'warn-bg', 4.5], ['warn', 'surface', 3],
  ['chart', 'surface', 3], ['chart-2', 'surface', 3], ['chart-3', 'surface', 3],
];

describe.each([['light', LIGHT], ['dark', DARK]] as const)('brand colour tokens (%s)', (_mode, t) => {
  const v = (k: string) => (k === 'white' ? WHITE : t[k]!);
  it.each(PAIRS)('%s on %s needs %s:1', (a, b, min) => {
    expect(v(a), `token ${a}`).toBeTruthy();
    expect(v(b), `token ${b}`).toBeTruthy();
    expect(ratio(v(a), v(b))).toBeGreaterThanOrEqual(min);
  });

  it('keeps ok and danger distinguishable from the orange primary', () => {
    const dist = (x: number, y: number) => Math.min(Math.abs(x - y), 360 - Math.abs(x - y));
    expect(dist(hue(t['primary']!), hue(t['ok']!))).toBeGreaterThan(60);
    expect(dist(hue(t['primary']!), hue(t['danger']!))).toBeGreaterThanOrEqual(20);
    const h = hue(t['primary']!);
    expect(h).toBeGreaterThan(10);
    expect(h).toBeLessThan(35); // orange
  });
});

describe('theme consistency', () => {
  it('dark block in the media query matches the forced dark block', () => {
    expect(tokens(mediaDarkBlock)).toEqual(DARK);
  });
  it('no leftover green brand colours in the stylesheet', () => {
    for (const old of ['#1f6f5c', '#4fbf9f', '#08201a', '#26a69a']) expect(css.toLowerCase()).not.toContain(old);
  });
  it('Android colorPrimary and the web primary are the same orange', () => {
    const colors = readFileSync(resolve(ROOT, 'android/app/src/main/res/values/colors.xml'), 'utf8');
    expect(colors.match(/name="colorPrimary">(#[0-9A-Fa-f]{6})/)![1]!.toLowerCase()).toBe(LIGHT['primary']);
    const bg = readFileSync(resolve(ROOT, 'android/app/src/main/res/values/ic_launcher_background.xml'), 'utf8');
    expect(bg).toContain('#E65100');
  });
  it('the launcher icon orange carries white graphics at >= 3:1 (non-text)', () => {
    expect(ratio('#e65100', WHITE)).toBeGreaterThanOrEqual(3);
  });
});
