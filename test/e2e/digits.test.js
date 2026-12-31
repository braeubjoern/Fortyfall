// Browser tests of the digit wheels (public/digits.js) for number fields on touch screens.
// The fields are injected into the admin page, so they do not depend on the ruleset page.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { startServer, launch } = require('../helpers');

let chromium;
try { ({ chromium } = require('playwright')); } catch { /* not installed: the tests are skipped */ }
const skip = !chromium && 'playwright is not installed (npm install, npx playwright install chromium)';

const ROOT = path.join(__dirname, '..', '..');
let browser, css = '';
before(async () => {
  if (skip) return;
  browser = await launch(chromium);
  // public/css is built by npm run build:css; until it is, the wheels' styles come from the same source, built here.
  if (!fs.readFileSync(path.join(ROOT, 'public', 'css', 'display.css'), 'utf8').includes('dig-btn')) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-digits-'));
    const out = path.join(dir, 'display.css');
    execFileSync(process.execPath, [path.join(ROOT, 'node_modules', '@tailwindcss', 'cli', 'dist', 'index.mjs'), '-i', 'styles/display.css', '-o', out], { cwd: ROOT, stdio: 'pipe' });
    css = fs.readFileSync(out, 'utf8');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
after(async () => { if (browser) await browser.close(); });

const touch = { hasTouch: true, isMobile: true, reducedMotion: 'reduce' };

// fn({ srv, page }): a touch page of the admin with the fields below, closed after fn. Script errors fail the test.
async function run(fn, { viewport = { width: 390, height: 844 }, options = touch } = {}) {
  const srv = await startServer();
  const errors = [];
  const ctx = await browser.newContext({ viewport, ...options });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/status of 404|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text()); });
  try {
    await p.goto(srv.url + '/admin');
    if (css) await p.addStyleTag({ content: css });
    await fn({ srv, p });
  } finally {
    await ctx.close();
    await srv.stop();
  }
  assert.deepEqual(errors, [], 'no script errors or CSP violations');
}

// Injects number inputs and attaches the wheels to them. spec: [{ label, digits, value, empty, disabled, min, max, zero }].
async function fields(p, spec, { preview = true } = {}) {
  await p.evaluate(({ spec, preview }) => {
    const box = document.createElement('div');
    box.id = 'fixture';
    box.style.cssText = 'position:fixed;top:0;left:0;z-index:900;background:#000;padding:8px';
    document.body.append(box);
    window.changes = [];
    document.addEventListener('change', (e) => changes.push(e.target.id));
    const list = spec.map((s, i) => {
      const input = document.createElement('input');
      input.type = 'number';
      input.id = `in${i}`;
      if (s.min !== undefined) input.min = s.min;
      if (s.max !== undefined) input.max = s.max;
      input.value = s.value;
      input.disabled = !!s.disabled;
      box.append(input);
      return { input, label: () => s.label, digits: s.digits, empty: !!s.empty, ...(s.zero ? { zero: () => s.zero } : {}) };
    });
    VLDigits.attach(list, {
      title: () => 'Lebenstasten',
      help: () => 'Wische oder tippe auf eine Zahl.',
      preview: preview ? (v) => `<b>${v.join(' · ')}</b>` : undefined,
    });
  }, { spec, preview });
}

const val = (p, i) => p.inputValue(`#in${i}`);
const changes = (p) => p.evaluate(() => changes.slice());
const sheet = (p) => p.locator('dialog.dig-sheet[open]');
const wheel = (p, n) => sheet(p).locator('[role=spinbutton]').nth(n);
const wheelValue = (p, n) => wheel(p, n).getAttribute('aria-valuenow');
const openField = (p, i) => p.tap(`#in${i} + .dig-btn`);

test('digit wheels: 5 to 6 by tap, by key; 40 to 41 on the last wheel; 9 to 0 and back', { skip }, () => run(async ({ p }) => {
  await fields(p, [{ label: 'Leben', digits: 1, value: 5 }, { label: 'Taste', digits: 4, value: 40 }]);
  await openField(p, 0);
  await sheet(p).waitFor();
  await wheel(p, 0).locator('.dig-down').tap();
  assert.equal(await wheelValue(p, 0), '6');
  await p.click('dialog.dig-sheet .btn.primary');
  assert.equal(await val(p, 0), '6');
  assert.deepEqual(await changes(p), ['in0']);

  await openField(p, 1);
  await sheet(p).waitFor();
  // The dialog holds all fields: wheel 0 is field 0, wheels 1 to 4 are the four digits of field 1.
  assert.equal(await wheelValue(p, 3), '4', 'the wheels show 0040');
  await wheel(p, 4).focus();
  await p.keyboard.press('ArrowUp');
  assert.equal(await wheelValue(p, 4), '1');
  await p.click('dialog.dig-sheet .btn.primary');
  assert.equal(await val(p, 1), '41');

  await openField(p, 0);
  await sheet(p).waitFor();
  await wheel(p, 0).focus();
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('ArrowDown');
  assert.equal(await wheelValue(p, 0), '4');
  await p.keyboard.press('9');
  assert.equal(await wheelValue(p, 0), '9', 'typing a digit sets it');
  await wheel(p, 0).focus();
  await p.keyboard.press('ArrowUp');
  assert.equal(await wheelValue(p, 0), '0', '9 goes on to 0');
  await p.click('dialog.dig-sheet .btn.primary');
  assert.equal(await val(p, 0), '0');
}));

test('digit wheels: cancel changes nothing; each changed field fires one change, empty means no value', { skip }, () => run(async ({ p }) => {
  await fields(p, [{ label: 'Leben', digits: 2, value: 20 }, { label: 'Ziel', digits: 2, value: '', empty: true }, { label: 'Fest', digits: 2, value: 7 }]);
  await openField(p, 0);
  await sheet(p).waitFor();
  await wheel(p, 1).locator('.dig-up').tap();
  await p.click('dialog.dig-sheet .btn:not(.primary)');
  await sheet(p).waitFor({ state: 'detached' });
  assert.equal(await val(p, 0), '20');
  assert.deepEqual(await changes(p), []);

  await openField(p, 1);
  await sheet(p).waitFor();
  assert.equal(await wheelValue(p, 3), '0', 'empty shows 0');
  await p.click('dialog.dig-sheet .btn.primary');
  assert.equal(await val(p, 1), '', 'untouched empty stays empty');

  await openField(p, 1);
  await sheet(p).waitFor();
  await wheel(p, 3).focus();
  await p.keyboard.press('ArrowUp');
  await p.click('dialog.dig-sheet .btn.primary');
  assert.equal(await val(p, 1), '1');

  await openField(p, 0);
  await sheet(p).waitFor();
  await wheel(p, 1).focus();
  await p.keyboard.press('ArrowUp');
  await p.keyboard.press('ArrowUp');
  await p.click('dialog.dig-sheet .btn.primary');
  assert.equal(await val(p, 0), '22');
  assert.deepEqual(await changes(p), ['in1', 'in0'], 'one change per changed field, untouched fields none');
}));

test('digit wheels: a zero field shows a word instead of tiles while empty', { skip }, () => run(async ({ p }) => {
  await fields(p, [{ label: 'Ziel', digits: 4, value: '', empty: true, zero: 'kein Ziel' }]);
  assert.equal(await p.locator('#in0 + .dig-btn .dig-tile').count(), 0, 'no tiles while empty');
  assert.equal(await p.locator('#in0 + .dig-btn .dig-word').textContent(), 'kein Ziel');
  assert.equal(await p.getAttribute('#in0 + .dig-btn', 'aria-label'), 'Ziel: kein Ziel');

  await openField(p, 0);
  await sheet(p).waitFor();
  await wheel(p, 3).focus();
  await p.keyboard.press('ArrowUp');
  await p.click('dialog.dig-sheet .btn.primary');
  assert.equal(await val(p, 0), '1');
  assert.equal(await p.locator('#in0 + .dig-btn .dig-word').count(), 0, 'the word is gone once a value is set');
  assert.equal(await p.locator('#in0 + .dig-btn .dig-tile').count(), 4);
}));

test('digit wheels: with a mouse nothing is attached', { skip }, () => run(async ({ p }) => {
  await fields(p, [{ label: 'Leben', digits: 2, value: 20 }]);
  assert.equal(await p.locator('.dig-btn').count(), 0);
  assert.equal(await p.locator('#in0').evaluate((e) => e.classList.contains('dig-hidden')), false);
}, { options: {} }));

test('digit wheels: the dialog fits at 320 and on a phone on its side without sideways scrolling', { skip }, async () => {
  const cases = [
    [{ width: 320, height: 568 }, [{ label: 'Leben', digits: 2, value: 40 }, { label: 'Taste', digits: 2, value: 7 }]],
    [{ width: 320, height: 568 }, [{ label: 'Leben', digits: 4, value: 1234 }]],
    // 740x360 without the title and the tabs of the app
    [{ width: 740, height: 250 }, [{ label: 'Leben', digits: 2, value: 40 }, { label: 'Taste', digits: 2, value: 7 }]],
    [{ width: 740, height: 250 }, [{ label: 'Leben', digits: 4, value: 1234 }]],
  ];
  for (const [viewport, spec] of cases) {
    await run(async ({ p }) => {
      await fields(p, spec);
      await openField(p, 0);
      await sheet(p).waitFor();
      const m = await p.evaluate(() => {
        const box = document.querySelector('dialog.dig-sheet[open] .dig-box');
        const r = box.getBoundingClientRect();
        return {
          left: r.left, right: r.right, top: r.top, bottom: r.bottom,
          innerW: innerWidth, innerH: innerHeight,
          sideways: document.documentElement.scrollWidth > innerWidth || box.scrollWidth > box.clientWidth,
          inside: box.scrollHeight > box.clientHeight,
        };
      });
      const at = `${viewport.width}x${viewport.height} ${spec.map((f) => f.digits).join('+')} digits`;
      assert.ok(m.left >= 0 && m.right <= m.innerW, `${at}: width ${m.left}..${m.right}`);
      assert.ok(m.top >= 0 && m.bottom <= m.innerH, `${at}: height ${m.top}..${m.bottom}`);
      assert.equal(m.sideways, false, `${at}: no sideways scrolling`);
      assert.equal(m.inside, false, `${at}: no scrolling inside the dialog`);
    }, { viewport });
  }
});
