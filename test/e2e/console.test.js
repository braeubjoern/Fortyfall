// Browser tests (Playwright, Chromium) of the console: its frame with tabs, and that every control still does its job.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, admin, call, nextState, joinPlayers, waitFor, PIN, AVATARS, launch } = require('../helpers');
const { tab, openRules } = require('./browser-kit');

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
const NAMES = ['game', 'players', 'seats', 'rules', 'history', 'system'];
const isOpen = (p, name) => p.waitForFunction((n) => document.querySelector('.con-panel:not([hidden])').getAttribute('aria-labelledby') === 'tab-' + n, name);
const focused = (p) => p.evaluate(() => document.activeElement.id);
// The server drops more than 20 messages per second of one page, a script is quicker than a hand.
const pace = () => new Promise((r) => setTimeout(r, 60));
const yes = (p) => p.click('.vl-dialog[open] [data-answer="yes"]');

test('console frame: no top bar, the page does not scroll, only the panel, at every size and in both looks', { skip }, () => run(async ({ srv, on, open }) => {
  await joinPlayers(srv, 6);
  await call(on, 'admin:settings', { language: 'de' });
  const p = await login(await open());
  for (const theme of ['woodcut', 'fantasy', 'collective']) {
    await call(on, 'admin:settings', { theme });
    await p.waitForSelector(`html[data-theme="${theme}"]`);
    for (const [width, height] of theme === 'woodcut' ? [[390, 844], [844, 390], [1440, 900]] : [[390, 844]]) {
      await p.setViewportSize({ width, height });
      for (const name of NAMES) {
        await tab(p, name);
        const at = `${theme} ${name} ${width}x${height}`;
        const m = await p.evaluate(() => {
          const panel = document.querySelector('.con-panel:not([hidden])');
          const css = getComputedStyle(panel);
          const first = [...panel.querySelectorAll('button, input, select')].find((e) => e.getClientRects().length);
          return {
            bar: document.querySelector('.topbar').getClientRects().length,
            page: [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth],
            side: panel.scrollWidth - panel.clientWidth,
            content: panel.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight),
            first: first ? first.getBoundingClientRect().top : 0,
            tabs: [...document.querySelectorAll('.con-tab')].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, r.right <= innerWidth, r.bottom <= innerHeight, e.querySelector('span').scrollWidth <= e.clientWidth]; }),
          };
        });
        assert.equal(m.bar, 0, `${at}: no top bar`);
        assert.ok(m.page[0] <= 0 && m.page[1] <= 0, `${at}: the page does not scroll ${m.page}`);
        assert.ok(m.side <= 0, `${at}: nothing sticks out of the panel`);
        for (const t of m.tabs) assert.ok(t[0] >= 44 && t[1] >= 44 && t[2] && t[3] && t[4], `${at}: tab ${t}`);
        if (width === 390) {
          assert.ok(m.content >= 360, `${at}: content ${m.content} px wide`);
          if (name !== 'history') assert.ok(m.first < 110, `${at}: first control at ${m.first} px`); // the empty History starts with two hints, its import button is below them.
        }
      }
    }
  }
  // The panel scrolls, and each tab keeps its place.
  await p.setViewportSize({ width: 390, height: 500 });
  await tab(p, 'players');
  await p.$eval('#tabPlayers', (e) => { e.scrollTop = 60; });
  await tab(p, 'rules');
  await tab(p, 'players');
  assert.equal(await p.$eval('#tabPlayers', (e) => e.scrollTop), 60);
}));

test('console login: field and button lie inside the screen, the addresses below them', { skip }, () => run(async ({ on, open }) => {
  await call(on, 'admin:settings', { language: 'de' });
  const p = await open();
  await p.locator('#consoleQr').waitFor(); // drawn a moment after the page
  for (const theme of ['woodcut', 'fantasy', 'collective']) {
    await call(on, 'admin:settings', { theme });
    await p.waitForSelector(`html[data-theme="${theme}"]`);
    for (const width of [390, 360]) {
      await p.setViewportSize({ width, height: 740 });
      const field = await p.locator('#pinInput').boundingBox();
      const button = await p.locator('#pinForm button').boundingBox();
      const qr = await p.locator('#consoleQr').boundingBox();
      assert.ok(button.x + button.width <= width - 8, `${theme} ${width}: ${JSON.stringify(button)}`);
      assert.ok(field.width >= 120 && field.height >= 44 && button.height >= 44 && Math.abs(field.y - button.y) < 1);
      assert.ok(button.y < 110 && qr.y > button.y + button.height);
    }
  }
  assert.equal(await p.isVisible('#conTabs'), false, 'no tabs before the login');
  await p.fill('#pinInput', '0000');
  await p.press('#pinInput', 'Enter');
  await p.waitForFunction(() => document.querySelector('#pinError').textContent);
  assert.equal(await p.getAttribute('#pinInput', 'aria-describedby'), 'pinError');
}));

test('console tabs: the ARIA pattern by keyboard, at the bottom and at the side', { skip }, () => run(async ({ srv, open }) => {
  await joinPlayers(srv, 2);
  const p = await login(await open());
  const tabs = await p.$$eval('#conTabs [role=tab]', (l) => l.map((e) => {
    const panel = document.getElementById(e.getAttribute('aria-controls'));
    return [e.getAttribute('aria-selected'), e.tabIndex, panel.getAttribute('role'), panel.getAttribute('aria-labelledby') === e.id, panel.hidden];
  }));
  assert.deepEqual(tabs, [['true', 0, 'tabpanel', true, false], ...Array(5).fill(['false', -1, 'tabpanel', true, true])]);
  assert.equal(await p.getAttribute('#conTabs', 'aria-label'), 'Console sections');
  assert.equal(await p.getAttribute('#conTabs', 'aria-orientation'), 'horizontal');
  await p.focus('#tab-game');
  await p.keyboard.press('ArrowRight');
  assert.equal(await focused(p), 'tab-people', 'Players is the first stop after Game');
  assert.equal(await p.isVisible('#tabGame'), true, 'moving the focus does not open a tab');
  await p.keyboard.press('Enter');
  await isOpen(p, 'players');
  await p.keyboard.press('End');
  assert.equal(await focused(p), 'tab-system');
  await p.keyboard.press('ArrowRight');
  assert.equal(await focused(p), 'tab-game', 'around the end');
  await p.keyboard.press('ArrowLeft');
  assert.equal(await focused(p), 'tab-system');
  await p.keyboard.press('Home');
  assert.equal(await focused(p), 'tab-game');
  // Away with Tab and back: the open tab has the focus again.
  await p.keyboard.press('Tab');
  assert.equal(await p.$eval('#tab-players', (e) => e.tabIndex), 0);
  // At the side: up and down, right goes into the panel, left stays.
  await p.setViewportSize({ width: 1300, height: 900 });
  await p.waitForSelector('#conTabs[aria-orientation="vertical"]');
  await p.focus('#tab-players');
  await p.keyboard.press('ArrowDown');
  assert.equal(await focused(p), 'tab-seats');
  await p.keyboard.press('ArrowLeft');
  assert.equal(await focused(p), 'tab-seats');
  await p.keyboard.press('Space');
  await isOpen(p, 'seats');
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.evaluate(() => document.querySelector('#tabSeats').contains(document.activeElement)), true);
  // The open tab is remembered in this browser tab.
  await p.reload();
  await p.waitForSelector('#adminView:not(.hidden)');
  await isOpen(p, 'seats');
}));

test('console: open attacks show on every tab, and never move the page right after a tap', { skip }, () => run(async ({ srv, on, open }) => {
  const [a, b, c] = await joinPlayers(srv, 3);
  await call(on, 'admin:settings', { parts: { attack: true } });
  await call(on, 'admin:start');
  const p = await login(await open({ hasTouch: true }));
  const top = (sel) => p.$eval(sel, (e) => e.getBoundingClientRect().top);
  const attack = (from, to, dmg) => call(from.socket, 'player:attack', { to: to.id, dmg, cmd: 0 });
  // The time of the last tap and of every change of the panel's place, measured in the page.
  await p.evaluate(() => {
    window.__tap = 0; window.__moves = [];
    addEventListener('pointerdown', () => { window.__tap = performance.now(); }, true);
    let last = document.querySelector('.con-panels').getBoundingClientRect().top;
    const look = () => {
      const now = document.querySelector('.con-panels').getBoundingClientRect().top;
      if (now !== last) { window.__moves.push(performance.now() - window.__tap); last = now; }
      requestAnimationFrame(look);
    };
    look();
  });
  const before_ = await top('.con-panels');
  await p.tap('#rollBox h3');
  await attack(a, b, 3);
  await waitFor(() => on.last.attacks.length === 1);
  await p.waitForTimeout(150);
  assert.equal(await top('.con-panels'), before_, 'not yet');
  await p.waitForSelector('.adm-atk-row');
  for (const name of NAMES) { await tab(p, name); assert.equal(await p.isVisible('.adm-atk-row'), true, name); }
  assert.match(await p.textContent('#admAttacksTitle'), /Open attacks \(1\)/);
  // A second one: the oldest stays, the rest opens on demand.
  await attack(c, b, 5);
  await p.waitForSelector('[data-atk-more]');
  assert.equal(await p.locator('.adm-atk-row').count(), 1);
  assert.match(await p.textContent('.adm-atk-row'), /P1.*P2/s);
  await p.tap('[data-atk-more]');
  assert.equal(await p.locator('.adm-atk-row').count(), 2, 'the own tap opens it at once');
  assert.equal(await p.getAttribute('[data-atk-more]', 'aria-expanded'), 'true');
  await p.tap('[data-atk-more]');
  const boxes = await p.$$eval('.adm-atk-btns .btn', (l) => l.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  assert.deepEqual(boxes[0], boxes[1], 'both answers have the same size');
  assert.ok(boxes[0][1] >= 44);
  // Answered: both off at once, the row goes later, so that a second tap hits nothing else.
  await p.waitForTimeout(700); // the own tap on "+1 more" may move the page, what follows may not
  await p.evaluate(() => { window.__moves = []; });
  await p.tap('[data-atk-gm="confirm"]');
  await waitFor(() => on.last.attacks.length === 1);
  assert.equal(on.last.players[1].life, 37);
  assert.deepEqual(await p.$$eval('.adm-atk-btns .btn', (l) => l.map((e) => e.disabled)), [true, true]);
  await p.waitForFunction(() => /P3/.test(document.querySelector('.adm-atk-row').textContent));
  assert.deepEqual(await p.$$eval('.adm-atk-btns .btn', (l) => l.map((e) => e.disabled)), [false, false]);
  await p.tap('[data-atk-gm="withdraw"]');
  await p.waitForSelector('#admAttacks', { state: 'hidden' });
  const moves = await p.evaluate(() => window.__moves);
  assert.ok(moves.length && moves.every((ms) => ms >= 590), `moves after a tap: ${moves}`);
  assert.equal(await top('.con-panels'), before_);
}));

test('console: a new phase opens the tab Game, but not while somebody types', { skip }, () => run(async ({ srv, on, open }) => {
  await joinPlayers(srv, 2);
  const p = await login(await open());
  await tab(p, 'rules');
  await call(on, 'admin:start');
  await isOpen(p, 'game');
  await tab(p, 'players');
  await p.focus('#adminPlayers [data-setlife] >> nth=0');
  await call(on, 'admin:toLobby');
  await p.waitForFunction(() => /Set up the round/.test(document.querySelector('#conText').textContent));
  await isOpen(p, 'players');
}));

test('console: updates keep the focus, the typed text and the rows that did not change', { skip }, () => run(async ({ srv, on, open }) => {
  const [a, b] = await joinPlayers(srv, 3);
  await call(on, 'admin:start');
  const p = await login(await open());
  await tab(p, 'players');
  await p.click(`#adminPlayers [data-open="${a.id}"]`);
  await p.focus(`[data-name="${a.id}"]`);
  await p.keyboard.press('End');
  await p.keyboard.type('xx');
  await p.$eval(`#adminPlayers [data-setlife="${b.id}"]`, (e) => { e.__same = true; });
  for (let i = 0; i < 5; i++) await call(b.socket, 'player:life', { delta: -1 });
  await p.waitForFunction((id) => document.querySelector(`#adminPlayers [data-setlife="${id}"]`).value === '35', b.id);
  assert.equal(await p.$eval(`#adminPlayers [data-setlife="${b.id}"]`, (e) => e.__same), true, 'the field is not replaced');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.name), a.id);
  assert.equal(await p.inputValue(`[data-name="${a.id}"]`), 'P1xx');
  // A choice that has the focus stays too, and a button pressed by keyboard.
  await p.focus(`#adminPlayers [data-life="${a.id}|1"]`);
  for (const want of ['41', '42']) {
    await p.keyboard.press('Enter');
    await p.waitForFunction(([id, v]) => document.querySelector(`#adminPlayers [data-setlife="${id}"]`).value === v, [a.id, want]);
  }
  await tab(p, 'rules');
  await openRules(p);
  await p.focus('#setTimer');
  await call(b.socket, 'player:life', { delta: -1 });
  await p.waitForTimeout(200);
  assert.equal(await focused(p), 'setTimer');
  // The mode and the goal wait until no game runs.
  const locked = () => p.evaluate(() => [document.querySelector('#setFormat').disabled, document.querySelector('#setGoal').disabled, document.querySelector('#modeHint').checkVisibility()]);
  assert.deepEqual(await locked(), [true, true, true]);
  await call(on, 'admin:toLobby');
  await isOpen(p, 'game');
  await tab(p, 'rules');
  await p.waitForSelector('#setFormat:enabled');
  assert.deepEqual(await locked(), [false, false, false]);
}));

test('console: status line, the error of the last action, connection lost', { skip }, () => run(async ({ srv, on, open }) => {
  const ps = await joinPlayers(srv, 2);
  const p = await login(await open());
  const text = (want) => p.waitForFunction((w) => document.querySelector('#conText').textContent === w, want);
  await text('Set up the round · 2/8');
  assert.equal(await p.isVisible('#conOffline'), false);
  ps[1].socket.close();
  await p.click('#conOffline');
  assert.match(await p.textContent('#conOffline'), /1 offline/);
  await isOpen(p, 'players');
  // Two-Headed Giant without teams: the tab Players says so.
  await call(on, 'admin:settings', { sharedLife: true });
  await p.waitForSelector('#tab-players .con-badge', { state: 'visible' });
  await call(on, 'admin:settings', { sharedLife: false, turnTimer: 120 });
  await call(on, 'admin:start');
  await text('Seating order is being set …');
  // Seats is under People: the badge shows on People, where the bar of Players and Seats may be closed (a phone).
  await p.waitForSelector('#tab-people .con-badge', { state: 'visible' });
  await call(on, 'admin:table', { action: 'autofill' });
  await call(on, 'admin:turn', { action: 'fixOrder' });
  for (let i = 0; i < 3; i++) await call(on, 'admin:turn', { action: 'skipConfirm' });
  await p.waitForFunction(() => /^Round 1 · P[12]$/.test(document.querySelector('#conText').textContent));
  assert.equal(await p.textContent('#conLive'), await p.textContent('#conText'), 'read out without the timer');
  await p.waitForFunction(() => /^[12]:\d\d$/.test(document.querySelector('.con-timer').textContent));

  // An error: a line under the status that can be closed. The next action that works clears it too.
  assert.equal(await p.$eval('#conNote', (e) => e.offsetHeight), 0);
  await tab(p, 'game');
  await p.evaluate(() => { const b = document.querySelector('#rollBtns [data-roll]'); b.dataset.roll = 'nothing'; b.click(); b.dataset.roll = 'd6'; });
  await p.waitForFunction(() => document.querySelector('#adminError').textContent);
  assert.equal(await p.getAttribute('#adminError', 'role'), 'alert');
  await p.click('#conNoteClose');
  assert.equal(await p.textContent('#adminError'), '');

  await srv.stop();
  await text('Connection lost …');
}));

test('console: after a restart the question takes the place of the tabs, logging out stays possible', { skip }, async () => {
  const first = await startServer();
  await joinPlayers(first, 2);
  await first.stop();
  const srv = await startServer({ dir: first.dir });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const p = await ctx.newPage();
    await p.goto(srv.url + '/admin');
    await login(p);
    await p.waitForSelector('#restoreBox', { state: 'visible' });
    assert.equal(await p.isVisible('#conTabs'), false);
    assert.equal(await p.isVisible('#tabGame'), false);
    const size = await p.$$eval('#restoreYes, #restoreNo', (l) => l.map((e) => [e.offsetWidth, e.offsetHeight]));
    assert.deepEqual(size[0], size[1]);
    await p.click('#restoreBox [data-logout]');
    await p.waitForSelector('#pinView', { state: 'visible' });
    await login(p);
    await p.click('#restoreYes');
    await p.waitForSelector('#conTabs', { state: 'visible' });
    assert.equal(await p.textContent('#conText'), 'Set up the round · 2/8');
  } finally {
    await ctx.close();
    await srv.stop();
  }
});

test('console in the phone app: the menu button stands in the status line, on the login and on the dashboard', { skip }, () => run(async ({ open }) => {
  const userAgent = 'Mozilla/5.0 FortyfallApp/1';
  const p = await open({ userAgent });
  const login_ = await p.locator('#pinView > .app-menu').boundingBox();
  assert.ok(login_.x + login_.width <= 390 && login_.width >= 44);
  const title = await p.locator('#pinLogin h1').boundingBox();
  assert.ok(title.y >= login_.y + login_.height, 'the title starts below the menu button');
  await login(p);
  const b = await p.locator('#conStatus > :first-child').boundingBox();
  assert.equal(await p.getAttribute('#conStatus > :first-child', 'data-app-menu'), 'start');
  assert.ok(b.x >= 0 && b.width >= 44 && b.height >= 44);
  const dash = await open({ userAgent }, '/dash');
  assert.equal(await dash.isVisible('.topbar > [data-app-menu]'), true);
  const web = await open({}, '/dash');
  assert.equal(await web.locator('[data-app-menu]').count(), 0, 'not in a browser');
}));

test('console: a lost connection leaves nothing switched off, sends nothing late and keeps the login', { skip }, () => run(async ({ srv, on, open }) => {
  const [a, b] = await joinPlayers(srv, 2);
  await call(on, 'admin:start');
  await call(a.socket, 'player:attack', { to: b.id, dmg: 3, cmd: 0 });
  const p = await open({}, '/about');
  await p.addInitScript(() => {
    let io;
    Object.defineProperty(window, 'io', { get: () => io, set: (f) => { io = Object.assign((...x) => (window.__socket = f(...x)), f); } });
  });
  await p.goto(srv.url + '/admin');
  await login(p);
  const confirm = '#admAttackList [data-atk-gm="confirm"]';
  await p.waitForSelector(confirm);
  await tab(p, 'seats');
  await p.waitForSelector('.seat[data-seat="0"]');
  const place = () => p.$eval('.seat[data-seat="0"]', (e) => e.style.left);
  const was = await place();
  // The tap and the moved seat are lost on the way, then the connection breaks.
  await p.evaluate(() => { const { engine } = window.__socket.io; engine.write = engine.send = () => {}; });
  await p.click(confirm);
  assert.equal(await p.isDisabled(confirm), true);
  await p.focus('.seat[data-seat="0"]');
  await p.keyboard.press('ArrowRight');
  assert.notEqual(await place(), was);
  await p.waitForTimeout(700); // the keys rest, the seat is sent
  // Without a connection a tap says so and is not kept for later.
  const said = await p.evaluate(() => {
    window.__socket.io.engine.close();
    document.querySelector('#admAttackList [data-atk-gm="withdraw"]').click();
    return document.querySelector('#adminError').textContent;
  });
  assert.equal(said, 'Connection lost …');
  await p.waitForFunction(() => window.__socket.connected);
  await p.waitForSelector(confirm + ':enabled');
  assert.equal(await place(), was, 'the seat is where the server has it');
  assert.equal(await p.isVisible('#adminView'), true);
  assert.ok(await p.evaluate(() => sessionStorage.getItem('vl-pin')), 'still logged in');
  assert.equal(on.last.attacks.length, 1);
  await p.click(confirm);
  await p.waitForSelector(confirm, { state: 'detached' });
}));

test('console: logging out closes the dialogs of the console', { skip }, () => run(async ({ srv, open }) => {
  const [a] = await joinPlayers(srv, 1);
  const p = await login(await open());
  await tab(p, 'players');
  await p.click(`#adminPlayers [data-open="${a.id}"]`);
  await p.click(`[data-avatar="${a.id}"]`);
  await p.waitForSelector('#avDialog[open]');
  await p.evaluate(() => document.querySelector('[data-logout]').click()); // as when the PIN is changed elsewhere
  await p.waitForSelector('#avDialog:not([open])', { state: 'attached' });
  assert.equal(await p.isVisible('#pinInput'), true);
}));

test('console: the dialog for a new device closes with its button, Escape, and when the player is gone', { skip }, () => run(async ({ srv, on, open }) => {
  const ps = await joinPlayers(srv, 2);
  const p = await login(await open());
  await tab(p, 'players');
  const shown = () => p.waitForSelector('#claimModal[open] svg');
  const gone = () => p.waitForSelector('#claimModal', { state: 'hidden' });
  const claim = `[data-claim="${ps[0].id}"]`;
  await p.click(`#adminPlayers [data-open="${ps[0].id}"]`);
  await p.click(claim);
  await shown();
  await p.click('[data-close-claim]');
  await gone();
  await p.click(claim);
  await shown();
  await p.keyboard.press('Escape');
  await gone();
  assert.equal(await p.evaluate(() => document.activeElement.dataset.claim), ps[0].id, 'the focus is back');
  await p.click(claim);
  await shown();
  await call(on, 'admin:kick', { id: ps[0].id });
  await gone();
}));

test('console: every control of a player, the game and the seats does its job', { skip }, () => run(async ({ srv, on, open }) => {
  const ps = await joinPlayers(srv, 3);
  const [a, b] = ps.map((x) => x.id);
  await call(ps[0].socket, 'player:counterAdd', { name: 'Energy' });
  const p = await login(await open({ viewport: { width: 1300, height: 900 } }));
  const state = (what, pred) => waitFor(() => on.last && pred(on.last)).then(pace, () => assert.fail(what));
  const pl = (s, id = a) => s.players.find((x) => x.id === id);
  const pick = (sel) => p.click('#adminPlayers ' + sel);

  await tab(p, 'players');
  await pick(`[data-open="${a}"]`);
  await p.fill(`[data-name="${a}"]`, 'Anna');
  await p.press(`[data-name="${a}"]`, 'Enter');
  await state('name', (s) => pl(s).name === 'Anna');
  await p.selectOption(`[data-color="${a}"]`, 'pink');
  await state('colour', (s) => pl(s).color === 'pink');
  await pick(`[data-avatar="${a}"]`);
  await p.click(`#avDialog [data-pick="${AVATARS.ids[50]}"]`);
  await state('avatar', (s) => pl(s).avatar === AVATARS.ids[50]);
  await p.selectOption(`[data-team="${a}"]`, '2');
  await state('team', (s) => pl(s).team === 2);
  await p.selectOption(`[data-team="${a}"]`, '');
  await state('no team', (s) => !pl(s).team);

  await call(on, 'admin:settings', { turnTimer: 120 });
  await tab(p, 'game');
  await p.click('[data-act="0"]');
  await state('start', (s) => s.phase === 'running');

  await tab(p, 'players');
  for (const [d, life] of [[-5, 35], [-1, 34], [1, 35], [5, 40]]) {
    await pick(`[data-life="${a}|${d}"]`);
    await state(`life ${d}`, (s) => pl(s).life === life);
  }
  await p.fill(`#adminPlayers [data-setlife="${a}"]`, '20');
  await p.press(`#adminPlayers [data-setlife="${a}"]`, 'Enter');
  await state('life typed', (s) => pl(s).life === 20);
  await pick(`[data-cmd="${a}|${b}|1|1"]`);
  await state('commander damage', (s) => pl(s).cmd[b] && pl(s).cmd[b][0] === 1);
  await pick(`[data-cmd="${a}|${b}|-1|1"]`);
  await state('commander damage back', (s) => !pl(s).cmd[b] || !pl(s).cmd[b][0]);
  await pick(`[data-ctr="poison|${a}||1"]`);
  await state('poison', (s) => pl(s).poison === 1);
  await pick(`[data-ctr="tax|${a}|1|2"]`);
  await state('tax', (s) => pl(s).tax[0] === 2);
  const own = pl(on.last).counters;
  if (own && own.length) {
    await pick(`[data-ctr="ctr|${a}|${own[0].id}|1"]`);
    await state('own counter', (s) => pl(s).counters[0].value === 1);
  }
  await p.check(`[data-partner="${a}"]`);
  await state('two commanders', (s) => pl(s).partner);
  await pick(`[data-ctr="tax|${a}|2|2"]`);
  await state('tax of the second', (s) => pl(s).tax[1] === 2);
  await pick(`[data-admk="monarch|${a}"]`);
  await state('monarch', (s) => s.markers.monarch === a);
  await p.waitForSelector(`[data-admk="monarch|${a}"][aria-pressed=true]`);
  await pick(`[data-admk="monarch|${a}"]`);
  await state('no monarch', (s) => !s.markers.monarch);
  await pick(`[data-concede="${a}"]`);
  await yes(p);
  await state('concede', (s) => pl(s).conceded);
  await pick(`[data-concede="${a}"]`);
  await state('back in the game', (s) => !pl(s).conceded);

  // Seats: the picked player goes to a seat, by mouse and by keyboard.
  await tab(p, 'seats');
  await p.waitForSelector('#seatFix [data-turn="fixOrder"]:disabled');
  await p.click(`[data-free="${a}"]`);
  await p.click('[data-seat="0"]');
  await state('seat', (s) => s.table.seats[0].pid === a);
  await p.waitForSelector('[data-seat="0"].taken');
  await p.focus('[data-seat="0"]');
  await p.keyboard.press('Enter');
  await p.click('#tblUnseat');
  await state('unseat', (s) => !s.table.seats[0].pid);
  await p.click('#tblAuto');
  await state('autofill', (s) => s.table.seats.every((x) => x.pid));
  await p.selectOption('#tblShape', 'rect');
  await state('shape', (s) => s.table.shape === 'rect');
  await p.waitForSelector('.tbl.shape-rect');
  const seat = await p.locator('[data-seat="0"]').boundingBox();
  await p.mouse.move(seat.x + 40, seat.y + 25);
  await p.mouse.down();
  await p.mouse.move(seat.x + 100, seat.y + 60, { steps: 4 });
  await p.mouse.up();
  const start = on.last.table.seats[0];
  await state('drag', (s) => s.table.seats[0].x !== 0.3 && s.table.seats[0].y > 0.12);
  assert.ok(start);
  assert.equal(await p.locator('.seat.sel').count(), 0, 'a move does not pick the seat');
  await p.click('#tblRelayout');
  await state('relayout', (s) => s.table.seats[0].y === 0.1);
  await p.click('#tblClear');
  await yes(p);
  await state('clear', (s) => s.table.seats.every((x) => !x.pid));
  await p.click('#tblAuto');
  await p.click('#seatFix [data-turn="fixOrder"]:not([disabled])');
  await state('order fixed', (s) => s.turn.status === 'confirm');
  await tab(p, 'game');
  assert.equal(await p.locator('#turnPanel .order li').count(), 3);
  await p.click('#turnPanel [data-turn="skipConfirm"]');
  await state('confirmed', (s) => s.turn.status === 'running' || s.turn.confirmed > 0);
  while (on.last.turn.status === 'confirm') await call(on, 'admin:turn', { action: 'skipConfirm' });

  // The turn
  const active = () => on.last.turn.active;
  let was = active();
  await p.click('[data-turn="next"]');
  await state('next', (s) => s.turn.active !== was);
  await p.click('[data-turn="prev"]');
  await state('previous', (s) => s.turn.active === was);
  await p.click('[data-turn="combat"]');
  await state('combat', (s) => s.turn.combatAt);
  await p.waitForSelector('#turnPanel .tt-combat');
  await p.click('[data-turn="combatEnd"]');
  await state('combat over', (s) => !s.turn.combatAt);
  const at = on.last.turn.startedAt;
  await p.click('[data-turn="restartTimer"]');
  await state('timer', (s) => s.turn.startedAt > at);
  for (const kind of ['d20']) {
    await p.click(`[data-roll="${kind}"]`);
    await state(kind, (s) => s.roll && s.roll.kind === kind);
    await p.waitForSelector(`[data-roll="${kind}"]:disabled`); // the page has it too: the next click waits for the end
    await p.waitForSelector(`[data-roll="${kind}"]:not([disabled])`); // enabled again before the next action: while it rolls, the console asks first
  }
  // The short rows beside it: a name opens the player.
  await p.click(`#gamePlayers [data-life="${b}|-1"]`);
  await state('life from the tab Game', (s) => pl(s, b).life === 39);
  await p.click(`#gamePlayers [data-open="${b}"]`);
  await isOpen(p, 'players');
  assert.equal(await p.getAttribute(`#adminPlayers [data-open="${b}"]`, 'aria-expanded'), 'true');

  await tab(p, 'seats');
  await p.click('#seatReconfirm');
  await yes(p);
  await state('confirm again', (s) => s.turn.status === 'confirm');
  const round = on.last.round;
  await tab(p, 'game');
  await p.click('#gameReroll');
  await p.locator('.vl-dialog[open]').waitFor();
  await p.click('.vl-dialog[open] [data-answer="no"]');
  await p.waitForTimeout(300);
  assert.equal(on.last.round, round, 'Cancel changes nothing');
  await p.click('#gameReroll');
  await yes(p);
  await state('draw again', (s) => s.round !== round);
  await p.click('[data-act="1"]');
  await yes(p);
  await state('new game', (s) => pl(s, b).life === 40);
  await p.click('[data-act="2"]');
  await yes(p);
  await state('lobby', (s) => s.phase === 'lobby');
  await tab(p, 'players');
  await pick(`[data-kick="${b}"]`);
  await yes(p);
  await state('kick', (s) => s.players.length === 2);
  // Without turns and without a draw, the button for it.
  await call(on, 'admin:settings', { turnTimer: null, startMode: 'manual' });
  await tab(p, 'game');
  await p.click('[data-act="0"]');
  await state('start without a draw', (s) => s.phase === 'running' && !s.startPlayerId);
  await p.click('#adminActions [data-do="draw"]');
  await state('draw', (s) => s.startPlayerId);
}));

test('console: with three players on a device the attack button is off and locked, with a note', { skip }, () => run(async ({ srv, on, open }) => {
  const players = await joinPlayers(srv, 3);
  const p = await login(await open());
  await tab(p, 'rules');
  await openRules(p);
  const show = () => p.$eval('#setDirectAttack', (e) => [e.checked, e.disabled]);
  assert.deepEqual([await show(), await p.isVisible('#attackHint')], [[true, false], false]);
  for (const x of players) await call(x.socket, 'player:hello', { token: x.token, device: 'one-device' });
  await p.waitForSelector('#attackHint', { state: 'visible' });
  assert.deepEqual(await show(), [false, true]);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/attack-locked.png` });
  await call(on, 'admin:kick', { id: players[2].id });
  await p.waitForSelector('#attackHint', { state: 'hidden' });
  assert.deepEqual(await show(), [true, false]);
}));

test('console: every setting is sent and shown, reset and log out', { skip }, () => run(async ({ srv, on, open }) => {
  await joinPlayers(srv, 2);
  const p = await login(await open());
  const setting = (name, pred) => waitFor(() => pred(name === 'attack' ? on.last.settings.parts.attack : on.last.settings[name])).then(pace, () => assert.fail(name));
  await tab(p, 'rules');
  await openRules(p);
  const format = on.last.formats.find((f) => f.life === 20).id;
  await p.selectOption('#setFormat', format);
  await setting('format', (v) => v === format);
  await p.fill('#setLife', '33');
  await p.press('#setLife', 'Enter');
  await setting('startingLife', (v) => v === 33);
  await p.selectOption('#setTimer', '180');
  await setting('turnTimer', (v) => v === 180);
  await p.selectOption('#setTimer', '');
  await setting('turnTimer', (v) => v === null);
  await call(on, 'admin:settings', { parts: { cmd: true } }); // the mode has no commander damage
  await p.waitForFunction(() => !document.querySelector('#setCmdLife').disabled);
  const flip = async (id, name) => {
    const was = await p.isChecked(id);
    assert.equal(await p.getAttribute(id, 'role'), 'switch');
    await p.click(`${id} >> xpath=..`, { position: { x: 5, y: 10 } }); // the whole row
    await setting(name, (v) => v === !was);
    await p.click(id);
    await setting(name, (v) => v === was);
  };
  for (const [id, name] of [['#setCmdLife', 'cmdAffectsLife'], ['#setDirectAttack', 'attack'], ['#setShared', 'sharedLife']]) await flip(id, name);
  for (const mode of ['roll', 'manual', 'auto']) {
    await p.selectOption('#setStartMode', mode);
    await setting('startMode', (v) => v === mode);
  }
  await p.click('#setShared');
  await p.waitForSelector('#sharedHint', { state: 'visible' });
  assert.match(await p.textContent('#sharedHint'), /P1, P2/);
  // Changed elsewhere: shown here.
  await call(on, 'admin:settings', { cmdAffectsLife: false });
  await p.waitForFunction(() => !document.querySelector('#setCmdLife').checked);

  await tab(p, 'system');
  await flip('#setAnim', 'animations');
  await flip('#setQuick', 'quickplay');
  await p.fill('#setOwnUrl', 'https://game.example.net');
  await p.press('#setOwnUrl', 'Enter');
  await setting('publicUrl', (v) => v === 'https://game.example.net');
  await p.selectOption('#setTheme', 'collective');
  await setting('theme', (v) => v === 'collective');
  await p.selectOption('#setLanguage', 'de');
  await setting('language', (v) => v === 'de');
  await p.waitForFunction(() => document.querySelector('#tab-seats').textContent.includes('Sitze'));
  assert.match(await p.textContent('#conVersion'), /^v\d/);
  const size = await p.$$eval('#resetAllBtn, #logoutBtn', (l) => l.map((e) => [e.offsetWidth, e.offsetHeight]));
  assert.deepEqual(size[0], size[1], 'reset and log out have the same size');
  await p.click('#resetAllBtn');
  await yes(p);
  await nextState(on, (s) => s.players.length === 0);
  await tab(p, 'system');
  await p.click('#logoutBtn');
  await p.waitForSelector('#pinView', { state: 'visible' });
  await p.reload();
  await p.waitForSelector('#pinView', { state: 'visible' });
  assert.equal(await p.isVisible('#adminView'), false);
}));

test('console on a phone: Players is off without players; with one, it opens Active players and Seats switches', { skip }, () => run(async ({ srv, open }) => {
  const p = await login(await open());
  for (const id of ['#tab-people', '#tab-players', '#tab-seats']) assert.equal(await p.isDisabled(id), true, `${id} without players`);
  await joinPlayers(srv, 1);
  await p.waitForFunction(() => !document.querySelector('#tab-people').disabled);
  assert.equal(await p.isVisible('#conSub'), false, 'the bar stays closed on a phone');
  await p.click('#tab-people');
  await isOpen(p, 'players');
  assert.equal(await p.getAttribute('#tab-players', 'aria-selected'), 'true');
  assert.equal(await p.getAttribute('#tab-people', 'aria-expanded'), 'true');
  await p.click('#tab-seats');
  await isOpen(p, 'seats');
  assert.equal(await p.getAttribute('#tab-seats', 'aria-selected'), 'true');
}));

test('console from 1024 px wide: the bar of Players stays in view beside the game', { skip }, () => run(async ({ srv, open }) => {
  await joinPlayers(srv, 2);
  const p = await login(await open({ viewport: { width: 1024, height: 768 } }));
  await p.waitForSelector('#conSub', { state: 'visible' });
  assert.equal(await p.isVisible('#tab-players'), true);
  assert.equal(await p.isVisible('#tab-seats'), true);
  assert.equal(await p.isVisible('#tabGame'), true, 'the game is open');
}));

test('console: the first PIN, and changing it', { skip }, async () => {
  const srv = await startServer({ env: { ADMIN_PIN: '' } });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const p = await ctx.newPage();
    await p.goto(srv.url + '/admin');
    await p.fill('#setupPin', '1234');
    await p.fill('#setupPin2', '1234');
    await p.press('#setupPin2', 'Enter');
    await p.waitForSelector('#conTabs', { state: 'visible' });
    await tab(p, 'system');
    await p.click('#pinBox summary');
    await p.fill('#pinCurrent', '1234');
    await p.fill('#pinNew', '5678');
    await p.fill('#pinNew2', '5678');
    await p.click('#pinChangeForm button');
    await p.waitForFunction(() => /PIN changed/.test(document.querySelector('#pinChangeMsg').textContent));
    assert.equal(await p.isVisible('#pinView'), false, 'this console stays logged in');
  } finally {
    await ctx.close();
    await srv.stop();
  }
});
