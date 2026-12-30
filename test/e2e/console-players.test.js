// Browser tests (Playwright, Chromium) of the console's tab Players: short and opened rows, and the avatar dialog.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, admin, call, joinPlayers, waitFor, PIN, AVATARS, launch } = require('../helpers');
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
    p.on('console', (m) => { if (m.type() === 'error' && !/status of 404|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text()); });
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
const row = (id) => `#adminPlayers .ap[data-key="${id}"]`;
const opener = (id) => `#adminPlayers [data-open="${id}"]`;
const opened = (p) => p.$$eval('#adminPlayers [aria-expanded=true]', (l) => l.map((e) => e.dataset.open));
const LONG = 'W'.repeat(28);

test('players: short rows at most 72 px, touch targets of 44 px, nothing cut off, at every size and in both looks', { skip }, () => run(async ({ srv, on, open }) => {
  const ps = await joinPlayers(srv, 8);
  await call(on, 'admin:settings', { language: 'de' });
  await call(on, 'admin:start');
  await call(on, 'admin:edit', { id: ps[1].id, name: LONG });
  await call(on, 'admin:partner', { id: ps[1].id, on: true });
  await call(ps[0].socket, 'player:counterAdd', { name: 'Energie' });
  await call(on, 'admin:life', { id: ps[2].id, value: -12 });
  await call(on, 'admin:marker', { kind: 'monarch', id: ps[1].id });
  const p = await login(await open({ hasTouch: true, reducedMotion: 'reduce' }));
  await tab(p, 'players');
  for (const theme of ['woodcut', 'fantasy', 'collective']) {
    await call(on, 'admin:settings', { theme });
    await p.waitForSelector(`html[data-theme="${theme}"]`);
    for (const [width, height] of [[390, 844], [360, 640], [844, 390], [820, 1180], [1440, 900], [1920, 1080]]) {
      await p.setViewportSize({ width, height });
      if ((await opened(p)).length) await p.click(opener(ps[0].id));
      const at = `${theme} ${width}x${height}`;
      const measure = () => p.evaluate(() => {
        const root = document.querySelector('#adminPlayers');
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16; // a TV shows everything larger
        const seen = [...root.querySelectorAll('button, select, input')].filter((e) => e.getClientRects().length);
        return {
          rows: [...root.querySelectorAll('.ap:not(.ap-opened)')].map((e) => e.getBoundingClientRect().height / rem),
          small: seen.filter((e) => e.type !== 'checkbox').filter((e) => { const r = e.getBoundingClientRect(); return r.width < 43.9 || r.height < 43.9; }).map((e) => e.outerHTML.slice(0, 80)),
          cut: [...root.querySelectorAll('.ap, .ap-row, .ap-body, .ap-line, button')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className} ${e.textContent.slice(0, 40)} ${e.scrollWidth}>${e.clientWidth}`),
          five: seen.filter((e) => /\|-5$/.test(e.dataset.life || '')).length,
        };
      });
      const shut = await measure();
      assert.equal(shut.rows.length, 8);
      assert.ok(Math.max(...shut.rows) <= 72.5, `${at}: rows ${shut.rows}`);
      assert.equal(await p.locator('[data-kick], [data-claim]').count(), 0, 'heavy actions only in the opened row');
      assert.equal(shut.five, width < 700 ? 0 : 8, `${at}: -5 in the short row`);
      await p.click(opener(ps[0].id));
      const full = await measure();
      assert.equal(full.five, width < 700 ? 1 : 8, `${at}: -5 once per player`);
      for (const m of [shut, full]) {
        assert.deepEqual(m.small, [], `${at}: too small`);
        assert.deepEqual(m.cut, [], `${at}: cut off`);
      }
    }
  }
}));

test('players: one opened row on a phone, several on wide screens, the pressed row stays in place', { skip }, () => run(async ({ srv, open }) => {
  const [a, b, c] = (await joinPlayers(srv, 4)).map((x) => x.id);
  const p = await login(await open());
  await tab(p, 'players');
  await p.click(opener(a));
  assert.deepEqual(await opened(p), [a]);
  assert.equal(await p.$eval(opener(a), (e) => !!document.getElementById(e.getAttribute('aria-controls'))), true);
  // The row above it closes: the finger is still on the same name.
  await p.$eval(opener(b), (e) => e.scrollIntoView({ block: 'start' }));
  const before_ = await p.$eval(opener(b), (e) => e.getBoundingClientRect().top);
  await p.click(opener(b));
  assert.deepEqual(await opened(p), [b]);
  const { top, bottom, view, end } = await p.evaluate((sel) => {
    const r = document.querySelector(sel).closest('.ap').getBoundingClientRect();
    const v = document.querySelector('#tabPlayers').getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, view: v.top, end: v.bottom };
  }, opener(b));
  assert.ok(top >= view - 1 && top <= Math.max(before_, view) + 100, `head of the row at ${top}, before ${before_}`);
  assert.ok(bottom <= end || end - top >= 160, 'the beginning of the opened part is shown');
  await p.keyboard.press('Enter');
  assert.deepEqual(await opened(p), [], 'closed by keyboard, the name still has the focus');
  await p.setViewportSize({ width: 1300, height: 900 });
  const tops = () => p.$$eval('#tabPlayers .ap', (els) => els.slice(0, 2).map((e) => Math.round(e.getBoundingClientRect().top)));
  const still = await tops();
  await p.click(opener(a));
  assert.deepEqual(await tops(), still, 'the page does not jump when a player opens');
  await p.click(opener(c));
  assert.deepEqual(await opened(p), [a, c]);
}));

test('players: nothing is lost while another client changes life all the time', { skip }, () => run(async ({ srv, on, open }) => {
  const [a, b] = await joinPlayers(srv, 3);
  await call(on, 'admin:start');
  const p = await login(await open());
  await tab(p, 'players');
  await p.click(opener(a.id));
  await p.fill(`[data-name="${a.id}"]`, 'Half a na');
  let life = 40;
  let running = true;
  const noise = (async () => { while (running) { await b.socket.timeout(3000).emitWithAck('player:life', { delta: -1 }); life--; await new Promise((r) => setTimeout(r, 100)); } })();
  try {
    await p.keyboard.type('me');
    await p.waitForTimeout(600);
    assert.equal(await p.inputValue(`[data-name="${a.id}"]`), 'Half a name');
    assert.equal(await p.evaluate(() => document.activeElement.dataset.name), a.id);
    for (const what of ['color', 'team', 'avatar']) {
      const sel = `#adminPlayers [data-${what}="${a.id}"]`;
      await p.focus(sel);
      await p.evaluate((x) => {
        const el = document.querySelector(x);
        window.__changes = 0;
        new MutationObserver((l) => { window.__changes += l.length; }).observe(el, { childList: true, subtree: true, attributes: true });
      }, sel);
      await p.waitForTimeout(500);
      assert.deepEqual(await p.evaluate((x) => [document.activeElement === document.querySelector(x), window.__changes], sel), [true, 0], `${what}: an open list would stay`);
    }
    // The dialog too, with its place in the grid.
    await p.click(`#adminPlayers [data-avatar="${a.id}"]`);
    await p.keyboard.press('ArrowRight');
    const at = await p.evaluate(() => document.activeElement.dataset.pick);
    await p.waitForTimeout(400);
    assert.equal(await p.evaluate(() => document.activeElement.dataset.pick), at);
    await p.keyboard.press('Escape');
  } finally { running = false; await noise; }
  await p.waitForFunction(([id, v]) => document.querySelector(`#adminPlayers [data-setlife="${id}"]`).value === v, [b.id, String(life)]);
}));

test('players: the avatar dialog by mouse and keyboard, taken ones are off, Cancel always in sight', { skip }, () => run(async ({ srv, on, open }) => {
  const [a, b] = await joinPlayers(srv, 2);
  const av = (id) => on.last.players.find((x) => x.id === id).avatar;
  const p = await login(await open());
  await tab(p, 'players');
  await p.click(opener(a.id));
  const button = `#adminPlayers [data-avatar="${a.id}"]`;
  const shut = () => p.waitForSelector('#avDialog', { state: 'hidden' });
  const back = () => p.evaluate(() => document.activeElement.dataset.avatar);
  for (const [width, height] of [[390, 844], [360, 640], [844, 390]]) {
    await p.setViewportSize({ width, height });
    await p.click(button);
    assert.equal(await p.locator('#avGrid button').count(), 100);
    assert.equal(await p.getAttribute('#avGrid [aria-pressed=true]', 'data-pick'), av(a.id));
    assert.equal(await p.evaluate(() => document.activeElement.dataset.pick), av(a.id), 'the focus is on the own one');
    assert.equal(await p.isDisabled(`#avGrid [data-pick="${av(b.id)}"]`), true);
    const cancel = await p.locator('#avCancel').boundingBox();
    const pic = await p.locator('#avGrid [aria-pressed=true]').boundingBox();
    assert.ok(cancel.height >= 44 && cancel.y + cancel.height <= height && cancel.x + cancel.width <= width, `Cancel at ${width}x${height}`);
    assert.ok(pic.width >= 71 && pic.y >= 0 && pic.y + pic.height <= cancel.y, `the own avatar is in sight at ${width}x${height}`);
    await p.click('#avCancel');
    await shut();
    assert.equal(await back(), a.id, 'the focus is back');
  }
  // Opened again before the event of the closing came: the dialog still works.
  await p.evaluate((sel) => {
    document.querySelector(sel).click();
    document.querySelector('#avCancel').click();
    document.querySelector(sel).click();
  }, button);
  await p.evaluate(() => new Promise((r) => setTimeout(r, 100)));
  await p.click('#avGrid [aria-pressed=true]');
  await shut();
  assert.equal(await back(), a.id);
  // By keyboard: the grid is one Tab stop, arrow keys move, Enter picks.
  await p.keyboard.press('Enter');
  await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'avCancel');
  await p.keyboard.press('Shift+Tab');
  await p.keyboard.press('ArrowDown');
  const want = await p.evaluate(() => document.activeElement.dataset.pick);
  assert.notEqual(want, av(a.id));
  await p.keyboard.press('Enter');
  await shut();
  await waitFor(() => av(a.id) === want);
  // Somebody else takes one meanwhile, then the player goes.
  await p.click(button);
  const free = AVATARS.ids.find((id) => id !== av(a.id) && id !== av(b.id));
  await call(on, 'admin:edit', { id: b.id, avatar: free });
  await p.waitForSelector(`#avGrid [data-pick="${free}"]:disabled`);
  await p.mouse.click(2, 2);
  await shut();
  await p.click(button);
  await call(on, 'admin:kick', { id: a.id });
  await shut();
  assert.equal(await p.locator('#adminPlayers .ap').count(), 1);
}));

test('players: the signs in the short row, names are only text', { skip }, () => run(async ({ srv, on, open }) => {
  const [a, b, c] = await joinPlayers(srv, 3);
  await call(on, 'admin:edit', { id: a.id, name: '<b id=x>&"\'' });
  await call(on, 'admin:team', { id: a.id, team: 2 });
  await call(on, 'admin:start');
  await call(on, 'admin:marker', { kind: 'monarch', id: a.id });
  await call(on, 'admin:concede', { id: c.id, on: true });
  b.socket.close();
  const p = await login(await open());
  await tab(p, 'players');
  await p.waitForSelector(`${row(b.id)} .ap-away`);
  assert.equal(await p.textContent(`${row(a.id)} .ap-name`), '<b id=x>&"\'');
  assert.equal(await p.locator('#x').count(), 0);
  assert.match(await p.textContent(`${row(a.id)} .ap-signs`), /Monarch.*Team 2/);
  assert.match(await p.textContent(`${row(b.id)} .ap-signs`), /not connected/);
  assert.match(await p.textContent(`${row(c.id)} .ap-signs`), /^Eliminated$/);
  assert.equal(await p.getAttribute(`#adminPlayers [data-setlife="${b.id}"]`, 'aria-label'), 'Life of P2');
  await p.click(opener(a.id));
  assert.equal(await p.locator(`${row(a.id)} [data-cmd="${a.id}|${b.id}|1|1"]`).getAttribute('aria-label'), 'Commander damage from P2: +1');
  // The other rows go on while a row goes away with the focus.
  await p.focus(`[data-name="${a.id}"]`);
  await call(on, 'admin:kick', { id: a.id });
  await p.waitForSelector(row(a.id), { state: 'detached' });
  assert.equal(await p.evaluate(() => document.activeElement.id), 'tabPlayers');
}));

test('players: a game on one device has no "New device" and no offline sign', { skip }, () => run(async ({ srv, open }) => {
  const [a, b] = await joinPlayers(srv, 2);
  b.socket.close();
  // What the phone app's own host says: no address to join, and "app" in the state.
  const p = await open();
  await p.route('**/api/join-info', (r) => r.fulfill({ json: { url: '', svg: '', dashUrl: '', localUrl: '' } }));
  await p.addInitScript(() => {
    const parse = JSON.parse;
    JSON.parse = (...x) => { const v = parse(...x); if (Array.isArray(v) && v[0] === 'state') v[1].app = true; return v; };
  });
  await p.reload();
  await login(p);
  await p.waitForSelector('body.in-app.no-join');
  await tab(p, 'players');
  await p.click(opener(a.id));
  assert.equal(await p.locator('#adminPlayers .ap-away, #adminPlayers .av.off').count(), 0);
  assert.equal(await p.isVisible('[data-claim]'), false);
  assert.equal(await p.isVisible('[data-kick]'), true);
}));

test('players: an eliminated player says "Eliminated", the minus is locked, the plus stays', { skip }, () => run(async ({ srv, on, open }) => {
  const ps = await joinPlayers(srv, 2);
  await call(on, 'admin:start');
  await call(on, 'admin:life', { id: ps[0].id, delta: -60 });
  const p = await login(await open({}));
  await tab(p, 'players');
  await p.waitForSelector(`${row(ps[0].id)} .ap-row.ap-dead`);
  assert.match(await p.textContent(`${row(ps[0].id)} .ap-words`), /Eliminated/);
  assert.equal(await p.isDisabled(`${row(ps[0].id)} [data-life$="|-1"]`), true, 'minus locked');
  assert.equal(await p.isDisabled(`${row(ps[0].id)} [data-life$="|1"]`), false, 'plus stays');
  assert.equal(await p.$(`${row(ps[1].id)} .ap-dead`), null, 'the others are not dimmed');
}));
