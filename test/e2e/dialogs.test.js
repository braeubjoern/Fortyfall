// The helpers of the pages for dialogs and for the phone app (public/common.js, public/dialog.js) in Chromium:
// the question, the menu button with its swipe, closing what is open, vibration. The app around the page is a fake.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, launch } = require('../helpers');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  /* not installed: the tests are skipped */
}
const skip = !chromium && 'playwright is not installed (npm install, npx playwright install chromium)';

let browser, srv;
before(async () => {
  if (skip) return;
  srv = await startServer();
  browser = await launch(chromium);
});
after(async () => {
  if (browser) await browser.close();
  if (srv) await srv.stop();
});

// The page under test: a head with room for the menu button, a button at the bottom edge and a list that scrolls.
const PAGE = `<!DOCTYPE html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/css/play.css"></head><body style="margin:0;height:100vh;overflow:hidden">
<div id="head" style="position:relative;height:60px"><span>head</span></div><button id="first">first</button>
<div id="list" style="position:fixed;left:0;bottom:0;width:100px;height:200px;overflow-y:auto"><div style="height:900px">list</div></div>
<button id="low" style="position:fixed;left:120px;right:0;bottom:0;height:70px">-1</button>
<script src="/i18n.js"></script><script src="/avatars.js"></script><script src="/rules.js"></script><script src="/common.js"></script><script src="/dialog.js"></script>
<script>window.taps = 0; document.getElementById('low').onclick = () => { taps += 1; };</script></body></html>`;
// The app's shell: the page in a frame, 20 px from the top and 10 px from the left.
const SHELL = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;overflow:hidden">
<script>window.calls = []; window.FortyfallShell = { openMenu: (r) => calls.push(['menu', r]), haptic: (k) => calls.push(['haptic', k]), share() {} };</script>
<iframe src="/t/page" style="position:fixed;border:0;left:10px;top:20px;width:370px;height:780px"></iframe></body></html>`;

// where: 'page' (a browser), 'shell' (in the app's frame) or 'server' (a server's page in the app).
async function run(where, fn, options = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, locale: 'en-US',
    ...(where === 'server' ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile FortyfallApp/1' } : {}), ...options,
  });
  const errors = [];
  try {
    await ctx.route('**/t/*', (route) => route.fulfill({ contentType: 'text/html', body: route.request().url().endsWith('shell') ? SHELL : PAGE }));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`${srv.url}/t/${where === 'shell' ? 'shell' : 'page'}`);
    const f = where === 'shell' ? p.frames()[1] : p.mainFrame();
    await f.waitForFunction(() => document.readyState === 'complete' && window.vlConfirm);
    await fn(p, f);
  } finally {
    await ctx.close();
  }
  assert.deepEqual(errors, []);
}

// One finger from [x, y] along the points, in px of the window.
async function finger(p, points, { step = 20 } = {}) {
  const cdp = await p.context().newCDPSession(p);
  const send = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  await send('touchStart', points[0]);
  for (const at of points.slice(1)) { await p.waitForTimeout(step); await send('touchMove', at); }
  await send('touchEnd');
  await p.waitForTimeout(50);
}
const UP = [[250, 780], [250, 760], [250, 735], [250, 715], [250, 690]];
const menus = (p) => p.evaluate(() => calls.filter((c) => c[0] === 'menu').length);
const answer = (f) => f.evaluate(() => window.ans);
const ask = (f, opts) => f.evaluate((o) => { window.ans = null; document.getElementById('first').focus(); vlConfirm('Sure?', o).then((v) => { window.ans = v; }); }, opts);

// ---------- the question

test('question: the answers, and where the focus is before and after', { skip }, () => run('page', async (p, f) => {
  const focus = () => f.evaluate(() => document.activeElement.dataset.answer || document.activeElement.id);
  for (const [opts, first, act, result] of [
    [{ ok: 'Remove' }, 'no', () => p.click('[data-answer="yes"]'), true],
    [{ ok: 'Remove' }, 'no', () => p.keyboard.press('Enter'), false],
    [{ danger: false }, 'yes', () => p.keyboard.press('Enter'), true],
    [{ danger: false }, 'yes', () => p.keyboard.press('Escape'), false],
    [{ danger: false }, 'yes', () => p.mouse.click(5, 5), false],
    [{ alert: true }, 'yes', () => p.keyboard.press('Escape'), false],
    [{}, 'no', () => f.evaluate(() => VL.closeLayer()), false],
  ]) {
    await ask(f, opts);
    assert.equal(await focus(), first, JSON.stringify(opts));
    assert.equal(await p.locator('dialog.vl-dialog').evaluate((d) => d.matches(':modal')), true);
    await act();
    await f.waitForFunction(() => window.ans !== null);
    assert.equal(await answer(f), result, JSON.stringify(opts));
    assert.equal(await p.locator('.vl-dialog').count(), 0, 'the dialog is gone');
    assert.equal(await focus(), 'first', 'the focus is back');
  }
}));

test('question: a click in the box, or a press that began in it, does not answer', { skip }, () => run('page', async (p, f) => {
  await ask(f, {});
  await p.click('.vl-dialog-text');
  await p.locator('.vl-dialog-text').hover();
  await p.mouse.down();
  await p.mouse.move(5, 5);
  await p.mouse.up();
  await p.waitForTimeout(50);
  assert.equal(await answer(f), null);
  assert.equal(await p.locator('.vl-dialog').isVisible(), true);
}));

test('question: Escape does not reach the page below it', { skip }, () => run('page', async (p, f) => {
  await f.evaluate(() => { window.keys = 0; document.addEventListener('keydown', () => { window.keys += 1; }); });
  await ask(f, {});
  await p.keyboard.press('Escape');
  await f.waitForFunction(() => window.ans === false);
  assert.equal(await f.evaluate(() => window.keys), 0);
}));

for (const [name, viewport, texts] of [
  ['a phone', { width: 390, height: 800 }, {}],
  ['a phone, long texts', { width: 320, height: 640 }, { ok: 'Delete the saved game and start a new one', cancel: 'No' }],
  ['a desktop', { width: 1440, height: 900 }, { ok: 'Remove' }],
]) {
  test(`question: both answers are equal in size and at least 44 px high on ${name}`, { skip }, () => run('page', async (p, f) => {
    await ask(f, texts);
    // Both at once and with the fonts there: a font that comes in between makes a button higher.
    const [no, yes] = await f.evaluate(async () => {
      await document.fonts.ready;
      return ['no', 'yes'].map((a) => { const r = document.querySelector(`[data-answer="${a}"]`).getBoundingClientRect(); return { width: r.width, height: r.height }; });
    });
    assert.ok(Math.abs(no.width - yes.width) < 1 && Math.abs(no.height - yes.height) < 1, JSON.stringify([no, yes]));
    assert.ok(no.height >= 44);
    assert.equal(await p.locator('[data-answer="no"]').getAttribute('class'), 'btn', 'Cancel is a full button');
  }, { viewport }));
}

// ---------- closing what is open

test('closeLayer: the top dialog first, a question that must be answered stays, nothing open is false', { skip }, () => run('page', async (p, f) => {
  const close = () => f.evaluate(() => VL.closeLayer());
  assert.equal(await close(), false);
  await f.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<dialog id="must">Block?</dialog>');
    const d = document.getElementById('must');
    d.addEventListener('cancel', (e) => e.preventDefault());
    d.showModal();
  });
  await ask(f, {});
  assert.equal(await close(), true);
  await f.waitForFunction(() => window.ans === false);
  assert.equal(await f.evaluate(() => document.getElementById('must').open), true);
  assert.equal(await close(), true, 'used, so the app does not leave the game');
  assert.equal(await f.evaluate(() => document.getElementById('must').open), true);
}));

// ---------- the app around the page

test('menu button: none in a browser, one in the app, at the place asked for', { skip }, async () => {
  await run('page', async (p, f) => {
    assert.deepEqual(await f.evaluate(() => [VL.shell(), VL.inServerView, VL.appMenu(document.getElementById('head')), document.querySelectorAll('.app-menu').length]), [null, false, null, 0]);
  });
  await run('shell', async (p, f) => {
    const r = await f.evaluate(() => {
      const head = document.getElementById('head');
      const b = VL.appMenu(head, { place: 'start' });
      return [b === head.firstElementChild, VL.appMenu(head) === b, document.querySelectorAll('.app-menu').length, b.getAttribute('aria-label'), b.getAttribute('aria-haspopup')];
    });
    assert.deepEqual(r, [true, true, 1, 'Menu', 'menu']);
    await f.evaluate(() => { document.querySelector('.app-menu').remove(); VL.appMenu(document.getElementById('head')); });
    assert.equal(await f.evaluate(() => document.querySelector('.app-menu') === document.getElementById('head').lastElementChild), true);
    await f.evaluate(() => { document.querySelector('.app-menu').remove(); VL.appMenu(document.getElementById('head'), { place: 'corner' }); I18N.setLang('de'); });
    assert.equal(await f.locator('.app-menu').getAttribute('aria-label'), 'Menü', 'follows the language');
    await f.evaluate(() => document.fonts.ready); // the word gets its width with the font
    const box = await f.locator('.app-menu').boundingBox();
    assert.deepEqual([box.height, box.x, box.y], [44, 10 + 8, 20 + 8], 'top left');
    assert.equal(await f.locator('.app-menu').textContent(), 'Menü', 'the word beside the symbol');
    assert.ok(box.width > 60);
    await f.locator('.app-menu').tap();
    const calls = await p.evaluate(() => window.calls);
    assert.deepEqual(calls, [['menu', { x: box.x, y: box.y, width: box.width, height: 44 }]], 'the place in the window of the app');
    assert.equal(await f.evaluate(() => document.activeElement.className), 'app-menu');
    await p.keyboard.press('Enter');
    assert.equal(await menus(p), 2, 'by keyboard');
  });
});

test("menu button on a server's page: asks the app by its address, the page stays", { skip }, () => run('server', async (p, f) => {
  const asked = [];
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Page.enable');
  cdp.on('Page.frameRequestedNavigation', (e) => asked.push(e.url));
  assert.equal(await f.evaluate(() => { VL.appMenu(document.getElementById('head'), { place: 'corner' }); return VL.inServerView; }), true);
  await p.tap('.app-menu');
  await p.waitForTimeout(300);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /^fortyfall-app:\/\/menu\?x=8&y=8&w=\d+&h=44$/);
  assert.match(p.url(), /\/t\/page$/);
}));

// With the first state the page draws the menu itself; while the game runs, a phone that hosts has only the seat.
test("menu button on a server's page: after the first state the page draws the menu itself, a phone that hosts has only the seat", { skip }, () => run('server', async (p, f) => {
  const asked = [];
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Page.enable');
  cdp.on('Page.frameRequestedNavigation', (e) => asked.push(e.url));
  const items = () => f.evaluate(() => [...document.querySelectorAll('#menu .sheet-item')].map((b) => b.textContent));
  await f.evaluate(() => { VL.pageState = { phase: 'lobby' }; VL.appMenu(document.getElementById('head')); });
  await p.tap('.app-menu');
  assert.deepEqual(await items(), ['My seat', 'Dashboard', 'Settings', 'To the start screen', 'Cancel']);
  await p.keyboard.press('Escape');
  await p.locator('#menu').waitFor({ state: 'detached' });
  await f.evaluate(() => { VL.pageState = { phase: 'running', app: true }; });
  await p.tap('.app-menu');
  assert.deepEqual(await items(), ['Back to the game', 'To the start screen', 'Cancel']);
  await p.click('#menu [data-id="leave"]');
  assert.match(await f.locator('.vl-dialog-text').textContent(), /^Leave this server\?/);
  await p.click('[data-answer="no"]');
  assert.deepEqual(asked, [], 'no address was asked');
}));

test('swipe up from the bottom edge opens the menu once, and the button under it does nothing', { skip }, () => run('shell', async (p, f) => {
  await f.evaluate(() => { VL.appMenu(document.getElementById('head')); VL.appMenu(document.getElementById('head')); });
  await finger(p, UP);
  assert.equal(await menus(p), 1);
  // The click the browser may still send for this touch is swallowed, the next tap works.
  await f.evaluate(() => document.getElementById('low').click());
  assert.equal(await f.evaluate(() => window.taps), 0);
  await p.touchscreen.tap(250, 780);
  assert.equal(await f.evaluate(() => window.taps), 1);
  assert.equal(await menus(p), 1);
}));

test('swipe: not when it is short, slow, sideways or starts too high, and not over a dialog, a field or a list that scrolls', { skip }, () => run('shell', async (p, f) => {
  await f.evaluate(() => VL.appMenu(document.getElementById('head')));
  const none = async (what, ...args) => { await finger(p, ...args); assert.equal(await menus(p), 0, what); };
  await none('short', [[250, 780], [250, 760], [250, 740]]);
  await none('slow', UP, { step: 220 });
  await none('sideways', [[250, 780], [280, 760], [310, 730], [330, 710]]);
  await none('too high', [[250, 700], [250, 670], [250, 640], [250, 600]]);
  await none('in a list that scrolls', UP.map(([, y]) => [50, y]));
  await ask(f, {});
  await none('over a dialog', UP);
  await f.evaluate(() => VL.closeLayer());
  await f.evaluate(() => { document.getElementById('low').outerHTML = '<input id="low" style="position:fixed;left:120px;right:0;bottom:0;height:70px">'; });
  await none('in a field', UP);
  // The list is at its end: nothing scrolls any more, so the swipe counts.
  await f.evaluate(() => { const l = document.getElementById('list'); l.scrollTop = l.scrollHeight; });
  await finger(p, UP.map(([, y]) => [50, y]));
  assert.equal(await menus(p), 1, 'at the end of the list');
}));

test('swipe: not on a page that scrolls', { skip }, () => run('shell', async (p, f) => {
  await f.evaluate(() => {
    VL.appMenu(document.getElementById('head'));
    document.body.style.cssText = 'margin:0';
    document.body.insertAdjacentHTML('beforeend', '<div style="height:3000px"></div>');
  });
  await finger(p, UP);
  assert.equal(await menus(p), 0);
}));

test('buzz: the haptics of the app by length, else the vibration of the browser', { skip }, async () => {
  await run('shell', async (p, f) => {
    await f.evaluate(() => { const { buzz } = VL; buzz(); buzz(25); buzz([80, 60, 80]); });
    assert.deepEqual(await p.evaluate(() => window.calls), [['haptic', 'tap'], ['haptic', 'press'], ['haptic', 'alert']]);
  });
  await run('page', async (p, f) => {
    await p.tap('#first');
    assert.deepEqual(await f.evaluate(() => { const got = []; navigator.vibrate = (x) => got.push(x); VL.buzz(); VL.buzz([80, 60, 80]); return got; }), [12, [80, 60, 80]]);
  });
});

test('icons: dice, markers, poison and concede have an icon of the look beside the word, no emoji', { skip }, () => run('page', async (p, f) => {
  const html = await f.evaluate(() => {
    const a = { id: 'a', name: 'Anna', life: 40, cmd: {}, color: 'red' };
    const b = { ...a, id: 'b' };
    const state = { phase: 'running', settings: {}, players: [a, b], markers: {} };
    return [VL.diceHtml(), VL.markersHtml(state, a), VL.countersHtml(state, a), VL.concedeLabel(a, state), VL.concedeLabel({ ...a, conceded: true }, state)];
  });
  const icons = html.map((h) => [...h.matchAll(/<i class="ico ico-([\w-]+)" aria-hidden="true"><\/i>/g)].map((x) => x[1]));
  assert.deepEqual(icons, [['d6', 'd20', 'coin'], ['monarch', 'initiative', 'blessing'], ['poison', 'tax'], ['flag'], ['undo']]);
  assert.doesNotMatch(html.join(''), /\p{Extended_Pictographic}/u);
}));
