// Themes: every theme is complete, and the components only use its values.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const THEMES = require('../public/themes.js');
const I18N = require('../public/i18n.js');
const { COLORS } = require('../server/core/limits.js');
const { freshState } = require('../server/core/state.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const names = (css) => new Set([...css.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]));
const own = THEMES.ids.filter((id) => id !== 'fantasy'); // fantasy = the values in theme.css

test('themes: each one has a stylesheet in every page, a name and existing images', () => {
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'styles/themes')).sort(), own.map((id) => `${id}.css`).sort());
  for (const id of THEMES.ids) assert.notEqual(I18N.t(`theme.${id}`), `theme.${id}`, `name of ${id}`);
  for (const id of own) {
    for (const page of ['display', 'play', 'about']) {
      assert.ok(read(`styles/${page}.css`).includes(`@import "./themes/${id}.css";`), `${page}.css imports ${id}`);
      assert.ok(fs.readFileSync(path.join(ROOT, `public/css/${page}.css`), 'utf8').includes(`[data-theme=${id}]`), `public/css/${page}.css is built with ${id}`);
    }
    for (const [, url] of read(`styles/themes/${id}.css`).matchAll(/url\("(\/img\/[^"]+)"\)/g)) assert.ok(fs.existsSync(path.join(ROOT, 'public', url)), url);
  }
});

test('themes: woodcut is the default, and a page has it before its stylesheet', () => {
  assert.equal(THEMES.ids[0], 'woodcut');
  assert.equal(freshState().settings.theme, 'woodcut');
  const { color } = THEMES.LIST[0];
  for (const f of ['public/index.html', 'public/play.html', 'public/about.html', 'mobile/shell/index.html']) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(html.includes(`<meta name="theme-color" content="${color}">`), f);
    assert.ok(html.indexOf('themes.js') < html.indexOf('<body'), `${f}: themes.js runs before the page is drawn`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.background_color, color);
  assert.equal(manifest.theme_color, color);
  assert.ok(read('public/sw.js').includes(`background:${color}`));
  for (const f of ['mobile/android/app', 'android-tv/app']) assert.match(read(`${f}/src/main/res/values/colors.xml`), new RegExp(`#(FF)?${color.slice(1)}<`, 'i'), f);
});

test('themes: they set only values that exist, and every colour', () => {
  const base = names(read('styles/theme.css'));
  const used = read('styles/display.css'); // values that a component reads with a default of its own
  const optional = /^--color-(fx-hit|fx-hit-glow|warn-dark)$/;
  for (const id of own) {
    const css = names(read(`styles/themes/${id}.css`));
    for (const n of css) assert.ok(base.has(n) || new RegExp(`var\\(${n}[,)]`).test(used + read(`styles/themes/${id}.css`)) || /^--radius-(md|lg|xl|2xl)$/.test(n), `${id}: ${n} is not used anywhere`);
    for (const n of base) if (n.startsWith('--color-') && !optional.test(n)) assert.ok(css.has(n), `${id}: ${n} is missing`);
  }
});

test('themes: the values of the console are there, and those of its look differ', () => {
  const values = (f) => Object.fromEntries([...read(f).matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map((m) => [m[1], m[2]]));
  const base = values('styles/theme.css');
  for (const n of ['--tap', '--status-h', '--tabs-h', '--rail-w', '--rail-wide-w', '--page-x']) assert.ok(base[n], n);
  for (const id of own) {
    const css = values(`styles/themes/${id}.css`);
    assert.ok(base['--line'] && css['--line'], `${id}: --line`);
    for (const n of ['--color-edge', '--bg-tab-on', '--tab-mark']) assert.ok(base[n] && css[n] && css[n] !== base[n], `${id}: ${n}`);
  }
});

test('themes: components use tokens, no colours of their own', () => {
  for (const page of ['display', 'play', 'about']) {
    // black and white (shadows, highlights) and #555 as a fallback are the only exceptions
    const found = read(`styles/${page}.css`).match(/#(?!(?:fff|000|555)\b)[0-9a-f]{3,8}\b|rgb\((?!0 0 0 |255 255 255 )[^)]*\)/gi) || [];
    assert.deepEqual(found, [], `styles/${page}.css`);
  }
});

test('themes: the browser bars match, text is readable on cards (WCAG AA, 4.5:1), fields have a visible edge', () => {
  const colours = (f) => Object.fromEntries([...read(f).matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const base = colours('styles/theme.css');
  for (const id of THEMES.ids) {
    const c = id === 'fantasy' ? base : { ...base, ...colours(`styles/themes/${id}.css`) };
    assert.equal(THEMES.LIST.find((x) => x.id === id).color, c['surface-950'], `${id}: the browser's bars have the page colour`);
    for (const n of ['ink-100', 'ink-300', 'ink-500', 'accent-100', 'accent-200', 'accent-300', 'harm-300', 'harm-400', 'heal-300', 'poison-300', 'warn']) {
      const ratio = (light(c[n]) + 0.05) / (light(c['surface-800']) + 0.05);
      assert.ok(ratio >= 4.5, `${id}: ${n} has only ${ratio.toFixed(1)}:1`);
    }
    for (const n of ['surface-900', 'surface-800']) { // borders of fields and switches (1.4.11)
      const ratio = (light(c.edge) + 0.05) / (light(c[n]) + 0.05);
      assert.ok(ratio >= 3, `${id}: edge has only ${ratio.toFixed(1)}:1 on ${n}`);
    }
    // text of a danger button, at the top edge of its gradient
    const danger = (light(c['ink-50']) + 0.05) / (light(c['harm-500']) + 0.05);
    assert.ok(danger >= 4.5, `${id}: the danger button has only ${danger.toFixed(1)}:1`);
  }
});

test('woodcut: text is readable on its blocks and on the rays of every player colour', () => {
  const css = read('styles/themes/woodcut.css');
  const c = Object.fromEntries([...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
  const linear = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const luma = (rgb) => rgb.reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const pairs = [['accent-100', 'surface-600'], ['ink-300', 'surface-600'], ['accent-300', 'surface-700'], ['ink-50', 'heal-600'], ['ink-50', 'harm-700'], ['ink-50', 'harm-500'],
    ['surface-950', 'accent-300'], ['ink-500', 'surface-850'], ['ink-100', 'accent-800'], ['accent-300', 'accent-800']];
  for (const [text, ground] of pairs) {
    const got = ratio(luma(linear(c[text])), luma(linear(c[ground])));
    assert.ok(got >= 4.5, `${text} on ${ground}: ${got.toFixed(1)}:1`);
  }
  // color-mix(in oklab): cube roots of the cone answers are mixed
  const toCone = ([r, g, b]) => [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  const share = 0.75 * Number(css.match(/--tint:\s*([\d.]+)/)[1]);
  const night = toCone(linear(c['surface-950']));
  for (const { id, hex } of THEMES.palette('woodcut')) {
    const [l, m, s] = toCone(linear(hex)).map((v, i) => (v * share + night[i] * (1 - share)) ** 3);
    const ray = luma([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]);
    const got = ratio(luma(linear(c['ink-100'])), ray);
    assert.ok(got >= 4.5, `text on the rays of ${id}: ${got.toFixed(1)}:1`);
    // white or #111, as VL.textOn in public/common.js
    const own = ratio(luma(linear(hex)), luma(linear(luma(linear(hex)) > 0.35 ? '#111111' : '#ffffff')));
    assert.ok(own >= 4.5, `text on ${id}: ${own.toFixed(1)}:1`);
  }
});

test('themes: each one has all 16 player colours, easy to tell apart', () => {
  const lab = (hex) => { // OKLab
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const seen = new Set();
  for (const id of THEMES.ids) {
    const p = THEMES.palette(id);
    assert.deepEqual(p.map((c) => c.id), COLORS, id);
    for (const [i, a] of p.entries()) {
      assert.match(a.hex, /^#[0-9a-f]{6}$/);
      for (const b of p.slice(i + 1)) assert.ok(Math.hypot(...lab(a.hex).map((v, k) => v - lab(b.hex)[k])) > 0.07, `${id}: ${a.id} and ${b.id} look alike`);
    }
    seen.add(p.map((c) => c.hex).join());
  }
  assert.equal(seen.size, THEMES.ids.length, 'every theme has its own');
  assert.deepEqual(THEMES.palette('unknown'), THEMES.palette('woodcut'));
});

test('themes: every look has its own logo and sets it', () => {
  const logos = THEMES.ids.map((id) => {
    const css = read(id === 'fantasy' ? 'styles/theme.css' : `styles/themes/${id}.css`);
    assert.ok(css.includes(`--img-logo: url("/img/themes/${id}-logo.svg")`), id);
    return read(`public/img/themes/${id}-logo.svg`);
  });
  assert.equal(new Set(logos).size, THEMES.ids.length);
});

test('themes: another look fades in, or changes at once', () => {
  const run = ({ hidden = false, matches = false, hasTransition = true } = {}, on = true) => {
    let changed = 0, transitions = 0;
    const startViewTransition = (change) => { transitions++; change(); return { ready: Promise.reject(new Error('skipped')) }; };
    globalThis.matchMedia = () => ({ matches });
    globalThis.document = hasTransition ? { hidden, startViewTransition } : { hidden };
    try { THEMES.fade(() => { changed++; }, on); } finally { delete globalThis.document; delete globalThis.matchMedia; }
    assert.equal(changed, 1);
    return transitions;
  };
  assert.equal(run(), 1); // normal: fades in
  assert.equal(run({}, false), 0); // on = false: at once
  assert.equal(run({ matches: true }), 0); // reduced motion: at once
  assert.equal(run({ hidden: true }), 0); // hidden page: at once
  assert.equal(run({ hasTransition: false }), 0); // browser without it: at once
});

test('themes: every page fades in', () => {
  for (const page of ['display', 'play', 'about']) {
    const css = fs.readFileSync(path.join(ROOT, `public/css/${page}.css`), 'utf8');
    assert.match(css, /@keyframes page-in/);
    assert.match(css, /animation:[^;}]*page-in/);
  }
});
