// Chess Claude brand assets: builds branding/*.svg and rasterises every Android + web icon from one horse silhouette.
// Run from the repo root:  node tools/generate_icons.mjs
// Needs Playwright's Chromium (it screenshots the SVG; no other image tooling). Output is committed, so CI never runs this.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RES = join(ROOT, 'android/app/src/main/res');
const PUBLIC = join(ROOT, 'app/public');
const BRAND = join(ROOT, 'branding');

export const ORANGE = '#E65100'; // brand colour: white on it is 3.79:1 (large/graphic OK); see contrast test for text pairs
const WHITE = '#FFFFFF';

// Horse (chess-knight) head, facing left, drawn in a 512 box. Bounding box about x 64..406, y 30..472, centre (235, 251).
const HORSE_D =
  'M 128 452 C 132 400 160 356 222 330 C 200 322 188 306 178 290 C 150 296 118 292 96 280 C 76 270 64 250 68 232 ' +
  'C 72 220 84 214 96 206 C 150 178 204 128 252 84 L 258 30 L 290 66 C 300 62 312 62 322 64 L 350 30 L 356 94 ' +
  'C 380 110 396 140 402 170 L 378 176 L 398 210 L 372 220 L 396 256 L 370 266 L 392 304 L 366 312 ' +
  'C 372 362 376 410 378 452 Z';
const BASE = '<rect x="104" y="440" width="298" height="34" rx="12"/>';
const EYE = '<circle cx="206" cy="178" r="14"/>';
const NOSTRIL = '<path d="M 88 240 C 92 250 100 254 108 254" stroke-width="9" fill="none" stroke-linecap="round" stroke="#000"/>';
const CX = 235, CY = 251;

/** Horse centred on (512/2) and scaled by `s`, white with transparent eye/nostril. */
function horse(fill, s, id) {
  const t = `translate(256 256) scale(${s}) translate(${-CX} ${-CY})`;
  return `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512"><rect width="512" height="512" fill="#fff"/>` +
    `<g fill="#000" transform="${t}">${EYE}${NOSTRIL}</g></mask></defs>` +
    `<g mask="url(#${id})"><g fill="${fill}" transform="${t}"><path d="${HORSE_D}"/>${BASE}</g></g>`;
}

const svg = (inner, size = 512) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">${inner}</svg>`;
const bgRect = (shape) =>
  shape === 'circle' ? `<circle cx="256" cy="256" r="256" fill="${ORANGE}"/>`
  : shape === 'round' ? `<rect width="512" height="512" rx="96" fill="${ORANGE}"/>`
  : `<rect width="512" height="512" fill="${ORANGE}"/>`;

// Adaptive icons: only the central 66/108 (61%) is guaranteed visible, so the horse+base (442 tall) is scaled to fit that circle.
const S_ADAPTIVE = 0.6;
const S_LEGACY = 0.8;
const S_FULL = 0.86;

const variants = {
  full: svg(bgRect('square') + horse(WHITE, S_FULL, 'm')), // store / source icon
  fullRound: svg(bgRect('round') + horse(WHITE, S_LEGACY, 'm')),
  circle: svg(bgRect('circle') + horse(WHITE, S_LEGACY, 'm')),
  foreground: svg(horse(WHITE, S_ADAPTIVE, 'm')),
  monochrome: svg(horse('#000', S_ADAPTIVE, 'm')),
  maskable: svg(bgRect('square') + horse(WHITE, 0.7, 'm')),
  favicon: svg(bgRect('round') + horse(WHITE, 0.84, 'm')),
};

function splash(w, h) {
  const logo = Math.round(Math.min(w, h) * 0.34);
  const s = (logo / 512) * 1.0;
  const t = `translate(${w / 2} ${h / 2}) scale(${s * 1.1}) translate(${-CX} ${-CY})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${ORANGE}"/>` +
    `<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#fff"/><g fill="#000" transform="${t}">${EYE}${NOSTRIL}</g></mask></defs>` +
    `<g mask="url(#m)"><g fill="${WHITE}" transform="${t}"><path d="${HORSE_D}"/>${BASE}</g></g></svg>`;
}

const write = (p, data) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); };

// SVG sources
write(join(BRAND, 'icon.svg'), variants.full + '\n');
write(join(BRAND, 'icon-foreground.svg'), variants.foreground + '\n');
write(join(BRAND, 'icon-monochrome.svg'), variants.monochrome + '\n');
write(join(PUBLIC, 'favicon.svg'), variants.favicon + '\n');

const browser = await chromium.launch();
async function png(svgText, w, h, out) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const sized = svgText.replace(/width="\d+" height="\d+"/, `width="${w}" height="${h}"`);
  await page.setContent(`<html><body style="margin:0;background:transparent">${sized}</body></html>`);
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
  await page.close();
}

const DENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [d, k] of Object.entries(DENS)) {
  const dir = join(RES, `mipmap-${d}`);
  await png(variants.fullRound, 48 * k, 48 * k, join(dir, 'ic_launcher.png'));
  await png(variants.circle, 48 * k, 48 * k, join(dir, 'ic_launcher_round.png'));
  await png(variants.foreground, 108 * k, 108 * k, join(dir, 'ic_launcher_foreground.png'));
  await png(variants.monochrome, 108 * k, 108 * k, join(dir, 'ic_launcher_monochrome.png'));
}
const SPLASH = {
  'drawable': [480, 320],
  'drawable-land-mdpi': [480, 320], 'drawable-land-hdpi': [800, 480], 'drawable-land-xhdpi': [1280, 720], 'drawable-land-xxhdpi': [1600, 960], 'drawable-land-xxxhdpi': [1920, 1280],
  'drawable-port-mdpi': [320, 480], 'drawable-port-hdpi': [480, 800], 'drawable-port-xhdpi': [720, 1280], 'drawable-port-xxhdpi': [960, 1600], 'drawable-port-xxxhdpi': [1280, 1920],
};
for (const [dir, [w, h]] of Object.entries(SPLASH)) await png(splash(w, h), w, h, join(RES, dir, 'splash.png'));

await png(variants.full, 512, 512, join(BRAND, 'icon-512.png'));
await png(variants.maskable, 512, 512, join(PUBLIC, 'icon-maskable-512.png'));
await png(variants.fullRound, 512, 512, join(PUBLIC, 'icon-512.png'));
await png(variants.fullRound, 192, 192, join(PUBLIC, 'icon-192.png'));
await png(variants.full, 180, 180, join(PUBLIC, 'apple-touch-icon.png'));
await png(variants.favicon, 48, 48, join(PUBLIC, 'favicon-48.png'));
await browser.close();

if (!existsSync(join(PUBLIC, 'manifest.webmanifest'))) console.log('note: app/public/manifest.webmanifest is hand-written and committed');
console.log('Chess Claude icons generated.');
