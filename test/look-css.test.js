// The build step that lets one tile have another look than the page (scripts/look-css.mjs).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const TAILWIND = path.join(ROOT, 'node_modules/@tailwindcss/cli/dist/index.mjs');

test('look-css: rules of a look reach the tile that has it, and no tile with another one', async () => {
  const { lookCss } = await import('../scripts/look-css.mjs');
  const not = ':not(:where(.look:not([data-theme=x]),.look:not([data-theme=x]) *))';
  const page = ':is(:root,.look)[data-theme=x]';
  const cases = {
    ':root,:host{--a:1}': ':root,:host,.look{--a:1}',
    ':root{--b:1}': ':root{--b:1}',
    '@layer t{:root[data-theme=x]{--a:2}}': `@layer t{${page}{--a:2}}`,
    ':root[data-theme=x] .cmd{top:0}': `${page} .cmd${not}{top:0}`,
    ':root[data-theme=x] .tile.dead:before{top:0}': `${page} .tile.dead${not}:before,.tile.dead.look[data-theme=x]:before{top:0}`,
    ':root[data-theme=x] .tile.up .life,:root[data-theme=x] .dot{top:0}': `${page} .tile.up .life${not},.tile.up.look[data-theme=x] .life,${page} .dot${not}{top:0}`,
    ':root[data-theme=x] :is(.tile-av,.dot){top:0}': `${page} :is(.tile-av,.dot)${not}{top:0}`,
    ':where(:root[data-theme=x]) :where(*){top:0}': `:where(${page}) :where(*)${not},:where(*):where(.look[data-theme=x]){top:0}`,
  };
  for (const [css, want] of Object.entries(cases)) assert.equal(lookCss(css), want, css);
});

test('look-css: the styles in public/css are the ones styles/ gives now', { skip: !fs.existsSync(TAILWIND) && 'Tailwind is not installed' }, () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-css.mjs'), '--check'], { stdio: 'pipe' });
  for (const page of ['display', 'play']) {
    assert.ok(fs.readFileSync(path.join(ROOT, `public/css/${page}.css`), 'utf8').includes(':root,:host,.look{'), page);
  }
});
