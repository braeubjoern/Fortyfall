// Browser tests of the console's tab Game and of the strip with the open attacks: what fits, what stays in its place.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, admin, call, joinPlayers, waitFor, PIN, launch } = require('../helpers');
const { tab } = require('./browser-kit');

let chromium;
try { ({ chromium } = require('playwright')); } catch { /* not installed: the tests are skipped */ }
const skip = !chromium && 'playwright is not installed (npm install, npx playwright install chromium)';

let browser;
before(async () => { if (!skip) browser = await launch(chromium); });
after(async () => { if (browser) await browser.close(); });

// fn({ srv, on, open }): on = a second console as a socket, open(options) = a page with /admin.
async function run(fn) {
  const srv = await startServer();
  const errors = [];
  const contexts = [];
  const open = async (options = {}, path = '/admin') => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
    contexts.push(ctx);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/status of 404|ERR_CONNECTION_REFUSED|LOCAL_NETWORK_ACCESS/.test(m.text())) errors.push(m.text()); });
    await p.goto(srv.url + path);
    return p;
  };
  try {
    await fn({ srv, on: await admin(srv), open });
  } finally {
    for (const c of contexts) await c.close();
    await srv.stop();
  }
  assert.deepEqual(errors, [], 'no script errors or CSP violations');
}
async function login(p) {
  await p.fill('#pinInput', PIN);
  await p.press('#pinInput', 'Enter');
  await p.waitForSelector('#adminView:not(.hidden)');
  return p;
}
// The server drops more than 20 messages per second of one page, a script is quicker than a hand.
const pace = () => new Promise((r) => setTimeout(r, 60));
const SIZES = [[390, 844], [360, 640], [844, 390], [820, 1180], [1440, 900], [1920, 1080]];
const box = (p, sel) => p.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; });

// A game whose first turn has begun.
async function play(srv, on, n, settings = {}) {
  const ps = await joinPlayers(srv, n);
  await call(on, 'admin:settings', { turnTimer: 120, parts: { attack: true }, ...settings });
  await call(on, 'admin:table', { action: 'autofill' });
  await call(on, 'admin:start');
  await call(on, 'admin:turn', { action: 'skipConfirm' });
  return ps;
}
const attack = (from, to, dmg, cmd = 0) => call(from.socket, 'player:attack', { to: to.id, dmg, cmd });

test('console game: End turn needs no scrolling and few Tab stops at every size, also with open attacks', { skip }, () => run(async ({ srv, on, open }) => {
  const [a, b, c] = await play(srv, on, 4, { language: 'de' });
  const p = await login(await open());
  for (const attacks of [false, true]) {
    if (attacks) {
      await attack(a, b, 7, 3);
      await attack(c, b, 2);
      await p.waitForSelector('[data-atk-more]');
    }
    for (const theme of ['woodcut', 'fantasy', 'collective']) {
      await call(on, 'admin:settings', { theme });
      await p.waitForSelector(`html[data-theme="${theme}"]`);
      for (const [width, height] of SIZES) {
        await p.setViewportSize({ width, height });
        const at = `${theme} ${width}x${height} attacks: ${attacks}`;
        const m = await p.evaluate(() => {
          const panel = document.querySelector('#tabGame');
          const next = panel.querySelector('[data-turn="next"]').getBoundingClientRect();
          // One line each: the text of a button is not higher than one and a half lines.
          const broken = [...document.querySelectorAll('#adminView .btn')].filter((e) => e.checkVisibility()).filter((e) => {
            const r = document.createRange(); r.selectNodeContents(e);
            return r.getBoundingClientRect().height > 2 * parseFloat(getComputedStyle(e).fontSize);
          }).map((e) => e.textContent.trim());
          return { inside: next.bottom <= panel.getBoundingClientRect().bottom, high: next.height, long: panel.scrollHeight / panel.clientHeight, broken };
        });
        assert.ok(m.inside && m.high >= 56, `${at}: End turn ${JSON.stringify(m)}`);
        assert.ok(m.long <= 2, `${at}: ${m.long} screens long`);
        assert.deepEqual(m.broken, [], `${at}: labels in two lines`);
        await p.focus('#tab-game');
        let stops = 0;
        while (stops < 11 && !(await p.evaluate(() => document.activeElement.dataset.turn === 'next'))) { await p.keyboard.press('Tab'); stops++; }
        assert.ok(stops <= 10, `${at}: ${stops} Tab stops`);
      }
    }
  }
}));

test('console game: the strip with the open attacks is low, "+2" keeps its place, both answers are equal', { skip }, () => run(async ({ srv, on, open }) => {
  const [a, b, c, d] = await play(srv, on, 4, { language: 'de' });
  const p = await login(await open({ hasTouch: true }));
  await attack(a, b, 7, 3);
  await attack(c, b, 2);
  await attack(d, c, 11, 11);
  await p.waitForFunction(() => /\+2/.test(document.querySelector('[data-atk-more]')?.textContent));
  assert.equal(await p.getAttribute('[data-atk-more]', 'aria-label'), '+2 weitere');
  for (const [width, height, most] of [[390, 844, 135], [360, 640, 155], [844, 390, 80], [820, 1180, 95], [1440, 900, 80]]) {
    await p.setViewportSize({ width, height });
    const strip = await box(p, '#admAttacks');
    assert.ok(strip.h <= most, `${width}: ${strip.h} px high`);
    const more = await box(p, '[data-atk-more]');
    const info = await box(p, '#admAttacks > .info-btn');
    const [no, yes_] = [await box(p, '[data-atk-gm="withdraw"]'), await box(p, '[data-atk-gm="confirm"]')];
    assert.ok(more.h >= 44 && more.w >= 44, `${width}: "+2" ${more.w}x${more.h}`);
    assert.deepEqual([no.w, no.h, no.y].map(Math.round), [yes_.w, yes_.h, yes_.y].map(Math.round), `${width}: same size`);
    assert.ok(no.h >= 44);
    // Nothing covers anything else.
    const who = await p.$$eval('.adm-atk-who > *', (l) => Math.max(...l.map((e) => e.getBoundingClientRect().right)));
    const free = width < 700 ? who : yes_.right;
    assert.ok(free <= more.x && more.right <= info.x && info.right <= width, `${width}: ${free} | ${more.x}-${more.right} | ${info.x}`);
    await p.tap('[data-atk-more]');
    assert.equal(await p.locator('.adm-atk-row').count(), 3);
    const now = await box(p, '[data-atk-more]');
    assert.deepEqual([now.x, now.y], [more.x, more.y], `${width}: a second tap hits the same button`);
    assert.ok((await box(p, '#admAttacks')).h <= height * 0.45 + 1);
    await p.tap('[data-atk-more]');
    assert.equal(await p.locator('.adm-atk-row').count(), 1);
  }
}));

test('console game: the combat phase moves no button, and words carry icons instead of signs', { skip }, () => run(async ({ srv, on, open }) => {
  await play(srv, on, 3, { language: 'de' });
  const p = await login(await open());
  const places = () => p.$$eval('#turnPanel .btn', (l) => l.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }));
  await p.waitForSelector('#turnPanel [data-turn="combat"] .ico-attack');
  const before_ = await places();
  await p.click('[data-turn="combat"]');
  await p.waitForSelector('#turnPanel .tt-combat .ico-attack');
  assert.deepEqual(await places(), before_);
  const signs = async () => p.$eval('#adminView', (e) => { e = e.cloneNode(true); e.querySelectorAll('[data-turn-timer], .con-x, .con-panel[hidden]').forEach((x) => x.remove()); return (e.textContent.match(/[\p{So}]/gu) || []).join(''); });
  assert.equal(await signs(), '');
  await tab(p, 'seats');
  assert.match(await p.textContent('#seatOrder .now'), /Am Zug/);
  assert.equal(await signs(), '');
  await tab(p, 'system');
  assert.equal(await signs(), '');
  await call(on, 'admin:settings', { language: 'en' });
  await p.waitForFunction(() => document.querySelector('#tab-seats').textContent.includes('Seats'));
  assert.equal(await signs(), '');
}));

test('console game: with turns, but before the starting player is drawn, only the button for the draw shows', { skip }, () => run(async ({ srv, on, open }) => {
  await joinPlayers(srv, 2);
  await call(on, 'admin:settings', { turnTimer: 120, startMode: 'manual' });
  await call(on, 'admin:table', { action: 'autofill' });
  await call(on, 'admin:start');
  const p = await login(await open());
  await p.waitForSelector('[data-do="draw"]');
  assert.equal(await p.isVisible('#turnPanel'), false);
  await p.click('[data-do="draw"]');
  await waitFor(() => on.last.turn.status === 'confirm');
  await p.waitForSelector('#turnPanel [data-turn="skipConfirm"]');
  assert.equal(await p.isVisible('[data-do="draw"]'), false);
}));

test('console game: in the lobby two rows of players at most, and the addresses beside them on a wide screen', { skip }, () => run(async ({ srv, open }) => {
  await joinPlayers(srv, 8);
  const p = await login(await open());
  await p.waitForFunction(() => document.querySelectorAll('.lobby-chip').length === 8);
  for (const [width, height] of SIZES) {
    await p.setViewportSize({ width, height });
    const rows = await p.$$eval('.lobby-chip', (l) => new Set(l.map((e) => Math.round(e.getBoundingClientRect().y))).size);
    assert.equal(rows, 2, `${width}`);
  }
  const start = await box(p, '[data-do="start"]');
  const qr = await box(p, '#consoleQr');
  const panel = await box(p, '#tabGame');
  assert.ok(qr.x > start.right && qr.y < start.bottom + 60, 'side by side');
  assert.ok(start.x - panel.x > 60, 'in the middle, not in the corner');
  await p.click('#lobbyPlayers');
  await p.waitForSelector('#tabPlayers:not([hidden])');
  await tab(p, 'game');
  await p.click('[data-do="start"]');
  await p.waitForSelector('[data-do="restart"]');
  await p.$eval('#consoleHead', (d) => { d.open = true; });
  for (const [width, height] of [[390, 844], [820, 1180], [1280, 900], [1920, 1080]]) {
    await p.setViewportSize({ width, height });
    const [code, button] = [await box(p, '#consoleQr'), await box(p, ':has(> [data-do="restart"])')]; // the row of both buttons
    assert.ok(code.w <= button.w + 1, `${width}: the code is no wider than the buttons`);
    const card = await box(p, '#consoleHead');
    assert.ok(Math.abs((code.x + code.right) / 2 - (card.x + card.right) / 2) < 2, `${width}: in the middle of the card`);
    const title = await box(p, '#consoleHead > h4');
    assert.ok(title.bottom <= code.y, `${width}: its heading above it`);
    const [name, info] = [await box(p, '#consoleHead > h4 span'), await box(p, '#consoleHead > h4 .info-btn')];
    assert.ok(Math.abs((name.x + info.right) / 2 - (card.x + card.right) / 2) < 2, `${width}: the heading in the middle`);
    assert.ok(Math.abs(code.w - code.h) < 1, `${width}: square`);
  }
}));

test('console game: sharing the address in the app and in the browser', { skip }, () => run(async ({ srv, open }) => {
  // The app shows the page in a frame and has the shell around it.
  const p = await open({}, '/about');
  // A server forbids frames, the app's own pages do not. Chromium then trusts the page less and keeps to polling.
  await p.route(/\/(about|admin)$/, async (route) => {
    const r = await route.fetch();
    const { 'content-security-policy': _csp, 'x-frame-options': _frame, ...headers } = r.headers();
    await route.fulfill({ response: r, headers });
  });
  await p.reload();
  await p.waitForFunction(() => document.getElementById('groups').children.length); // the page is still filling itself until then
  await p.evaluate(() => {
    window.answer = 'shared';
    window.FortyfallShell = { openMenu() {}, haptic() {}, share: async (x) => { window.asked = x; if (window.answer === 'throw') throw new Error('no'); return window.answer; } };
    document.body.innerHTML = '<iframe src="/admin" width="390" height="800"></iframe>';
  });
  const f = p.frameLocator('iframe');
  await f.locator('#pinInput').fill(PIN);
  await f.locator('#pinInput').press('Enter');
  const button = f.locator('#shareBtn');
  await button.waitFor();
  const url = await f.locator('#consoleJoinUrl').textContent();
  assert.equal(await f.locator('#consoleJoinUrl a').getAttribute('href'), '/play');
  assert.equal(await f.locator('#consoleJoinUrl a').getAttribute('target'), null);
  const marked = () => f.locator('body').evaluate(() => getSelection().toString().trim());
  const press = async (answer) => {
    await p.evaluate((x) => { window.answer = x; window.asked = null; document.querySelector('iframe').contentWindow.getSelection().removeAllRanges(); }, answer);
    await button.click();
    await p.waitForFunction(() => window.asked);
    await p.waitForTimeout(50);
    return [await f.locator('#shareMsg').textContent(), await marked()];
  };
  for (const quiet of ['shared', 'cancelled']) assert.deepEqual(await press(quiet), ['', ''], quiet);
  assert.deepEqual(await p.evaluate(() => [window.asked.url, window.asked.title, window.asked.rect.width > 0]), [url, 'Fortyfall', true]);
  assert.deepEqual(await press('copied'), ['Address copied.', '']);
  assert.deepEqual(await press('failed'), ['', url.trim()], 'marked, to copy it by hand');
  assert.deepEqual(await press('throw'), ['', url.trim()]);

  // Without the app: the clipboard, and if there is none the address is marked.
  const web = await login(await open());
  await web.evaluate(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (x) => { window.copied = x; } }, configurable: true });
  });
  await web.click('#shareBtn');
  await web.waitForFunction(() => document.querySelector('#shareMsg').textContent === 'Address copied.');
  assert.equal(await web.evaluate(() => window.copied), await web.textContent('#consoleJoinUrl'));
  await web.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }));
  await web.click('#shareBtn');
  await web.waitForFunction(() => getSelection().toString().trim() === document.querySelector('#consoleJoinUrl').textContent.trim());
  assert.equal(await web.textContent('#shareMsg'), '');
}));

test('console game: the game mode is chosen in the lobby, the rules open from it, and it is gone during a game', { skip }, () => run(async ({ srv, on, open }) => {
  await joinPlayers(srv, 2);
  const p = await login(await open());
  await tab(p, 'game');
  await p.waitForSelector('#modeBox:not(.hidden)');
  await p.setViewportSize({ width: 1280, height: 900 });
  assert.ok(Math.abs((await box(p, '#lobbyFormat')).y - (await box(p, '#modeRules')).y) <= 2, 'choose and edit stand side by side');
  await p.selectOption('#lobbyFormat', 'brawl');
  await waitFor(() => on.last.settings.format === 'brawl');
  // The page draws the new state a moment after the other client has it.
  await p.waitForFunction((life) => document.querySelector('#lobbyModeLife').textContent.includes(life), String(on.last.settings.startingLife));
  await p.click('#modeRules');
  await p.waitForSelector('#tabRules:not([hidden])');
  assert.equal(await p.inputValue('#setFormat'), 'brawl');
  await tab(p, 'game');
  await p.click('[data-do="start"]');
  await p.waitForSelector('#modeBox.hidden', { state: 'attached' });
}));

test('console game: without the dice part the starting player can still be drawn again', { skip }, () => run(async ({ srv, on, open }) => {
  await joinPlayers(srv, 2);
  await call(on, 'admin:settings', { parts: { dice: false }, startMode: 'auto' });
  await call(on, 'admin:start');
  const p = await login(await open());
  await tab(p, 'game');
  await p.waitForSelector('#gameReroll:not(.hidden)');
  assert.equal(await p.isVisible('#rollBox'), true);
  assert.equal(await p.isVisible('#rollTitle'), false, 'no heading for the dice');
  assert.equal(await p.locator('#rollBtns [data-roll]').count(), 0, 'no dice buttons (the row may stay for the Cards button)');
}));

test('console: when the last player leaves, the focus leaves the Players tabs', { skip }, () => run(async ({ srv, on, open }) => {
  const [a] = await joinPlayers(srv, 1);
  const p = await login(await open());
  await tab(p, 'players');
  await p.focus('#tab-players');
  await call(on, 'admin:kick', { id: a.id });
  await p.waitForFunction(() => document.querySelector('#tab-people').disabled);
  await p.waitForFunction(() => document.activeElement && document.activeElement.id === 'tab-game');
}));
