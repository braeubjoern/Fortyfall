// The table and the player page inside the phone app: the menu button where panels meet, room for everything in
// every panel, and life buttons that stay in place. The app around the page is a fake (see dialogs.test.js).
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, admin, call, joinPlayers, nextState, waitFor, launch } = require('../helpers');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  /* not installed: the tests are skipped */
}
const skip = !chromium && 'playwright is not installed (npm install, npx playwright install chromium)';

let browser;
before(async () => {
  if (!skip) browser = await launch(chromium);
});
after(async () => { if (browser) await browser.close(); });

// The smallest window of each shape. What fits here fits in a larger one.
const PHONES = [[360, 640], [667, 331], [844, 390]];
const LARGE = [[600, 960], [1024, 768]];
const LONG = 'Tapir mit sehr langem Namen'; // up to 28 characters

const SHELL = (path) => `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;overflow:hidden">
<script>window.calls = []; window.FortyfallShell = { openMenu: (r) => calls.push(r), haptic() {}, share() {} };</script>
<iframe src="${path}" style="position:fixed;border:0;inset:0;width:100%;height:100%"></iframe></body></html>`;

// Runs fn({ srv, gm, open }) with a server of its own. open(players, { app, path, size }) gives { p, f }: the window and
// the frame with the page; with app = false the page is in a browser. players are the seats of the device.
async function run(fn) {
  const srv = await startServer();
  const ctxs = [];
  const errors = [];
  const open = async (players, { app = true, path = '/play', size = [390, 844] } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, hasTouch: true, isMobile: true, locale: 'en-US' });
    ctxs.push(ctx);
    await ctx.route('**/t/shell', (r) => r.fulfill({ contentType: 'text/html', body: SHELL(path) }));
    // The server forbids frames; the app has its own copy of the pages.
    if (app) await ctx.route((u) => u.pathname === '/play', async (r) => {
      const response = await r.fetch();
      const headers = { ...response.headers() };
      delete headers['content-security-policy'];
      delete headers['x-frame-options'];
      await r.fulfill({ response, headers });
    });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(srv.url + '/about');
    await p.evaluate((tokens) => {
      if (tokens.length > 1) localStorage.setItem('vl-seats', JSON.stringify(tokens.map((_, i) => String(i + 1))));
      tokens.forEach((token, i) => localStorage.setItem(i ? `vl-token-${i + 1}` : 'vl-token', token));
    }, players.map((x) => x.token));
    await p.goto(srv.url + (app ? '/t/shell' : path));
    const f = app ? await waitFor(() => p.frames().find((x) => x.url().includes('/play'))) : p.mainFrame();
    await f.waitForFunction(() => document.readyState === 'complete');
    return { p, f };
  };
  try {
    await fn({ srv, gm: await admin(srv), open });
  } finally {
    for (const c of ctxs) await c.close();
    await srv.stop();
  }
  assert.deepEqual(errors, []);
}

const resize = (p, [width, height]) => p.setViewportSize({ width, height });
const rotate = (f, turned) => f.evaluate((list) => document.querySelectorAll('.seat').forEach((s, i) => {
  if (s.classList.contains('rot') !== list[i]) s.querySelector('.seat-flip').click();
}), turned);

// What is wrong with the table in the current window, as a list. Counts the button of the app's menu (44 px to touch).
const problems = (f) => f.evaluate(() => {
  const out = [];
  const box = (el) => el.getBoundingClientRect();
  const hit = (a, b) => !(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5);
  const name = (el) => el.textContent.trim() || el.className;
  const shown = (el) => el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
  const text = (el) => { const r = document.createRange(); r.selectNodeContents(el); const b = box(r); const cut = el.classList.contains('g-life') ? b.height * 0.2 : 2; return { left: b.left, right: b.right, top: b.top + cut, bottom: b.bottom - cut }; };
  const menu = document.querySelector('.table-bar .radial-centre');
  const bar = document.querySelector('.table-bar');
  const m = shown(bar) ? box(bar) : null;
  if (document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight) out.push('the page scrolls');
  if (menu && shown(menu) && (box(menu).width < 44 || box(menu).height < 44)) out.push('the menu button is too small');
  const seats = [...document.querySelectorAll('.seat')];
  if (m) {
    const x = (m.left + m.right) / 2, y = (m.top + m.bottom) / 2;
    const touches = seats.filter((s) => { const r = box(s); return x > r.left - 3 && x < r.right + 3 && y > r.top - 3 && y < r.bottom + 3; });
    const marked = seats.filter((s) => s.dataset.meet);
    if (touches.length < 2 || touches.some((s) => !marked.includes(s)) || touches.length !== marked.length) out.push(`the bar touches ${touches.length} panels, ${marked.length} know it`);
  }
  seats.forEach((s, i) => {
    const say = (what) => out.push(`panel ${i + 1}${s.classList.contains('rot') ? ' (turned)' : ''}: ${what}`);
    const r = box(s);
    const body = s.querySelector('.seat-body');
    if (body.scrollHeight > body.clientHeight + 1) say('the content does not fit');
    const buttons = [...s.querySelectorAll('.seat-body button, .seat-flip')].filter(shown);
    const inList = (b) => b.closest('.s-atk-out, .seat-center'); // these scroll
    const lines = [...s.querySelectorAll('.g-life, .s-turn .t-label, .s-status, .s-name, .s-note')].filter((l) => shown(l) && l.textContent.trim());
    for (const l of s.querySelectorAll('.cmd-txt, .atk-line')) {
      if (shown(l) && (l.scrollWidth > l.clientWidth + 1 || (l.matches('.atk-line') && l.clientWidth < 40))) say(`"${l.textContent}" has no room`);
    }
    for (const l of lines) {
      const lb = text(l);
      const clip = l.matches('.s-name, .s-note, .t-label') ? box(l) : lb;
      const b0 = { left: Math.max(lb.left, clip.left), right: Math.min(lb.right, clip.right), top: Math.max(lb.top, clip.top), bottom: Math.min(lb.bottom, clip.bottom) };
      if (m && hit(m, b0)) say(`the menu covers "${l.textContent.trim()}"`);
      for (const b of buttons) if (!b.contains(l) && !l.contains(b) && hit(b0, box(b))) say(`${name(b)} covers "${l.textContent.trim()}"`);
      for (const o of lines) if (o !== l && l.matches('.g-life') && hit(b0, box(o))) say(`the life total covers "${o.textContent.trim()}"`);
    }
    buttons.forEach((b, k) => {
      const br = box(b);
      if (!inList(b)) {
        if (br.left < r.left - 0.5 || br.right > r.right + 0.5 || br.top < r.top - 0.5 || br.bottom > r.bottom + 0.5) say(`${name(b)} sticks out`);
        if (b.scrollWidth > b.clientWidth + 1) say(`${name(b)} is cut`);
      }
      if (b.matches('.lbtn') && (br.height < (r.height < 180 || s.querySelector('.atk-asked') ? 32 : 40) || br.width < 44)) say(`life button ${Math.round(br.width)}x${Math.round(br.height)}`);
      // The touch area of a lower row reaches into the gaps (::after).
      if (b.matches('.s-cmd, .s-atk, .undo-btn, .seat-flip')) {
        const more = b.matches('.seat-flip') ? 0 : -2 * parseFloat(getComputedStyle(b, '::after').top);
        if (br.width < 43.5 || br.height + more < 43.5) say(`${name(b)}: ${Math.round(br.width)}x${Math.round(br.height + more)} to touch`);
      }
      const clip = inList(b) ? box(inList(b)) : br;
      const seen = { left: Math.max(br.left, clip.left), right: Math.min(br.right, clip.right), top: Math.max(br.top, clip.top), bottom: Math.min(br.bottom, clip.bottom) };
      if (b.matches('.atk-withdraw') && (seen.bottom - seen.top < br.height - 1 || seen.right - seen.left < br.width - 1 || b.scrollWidth > b.clientWidth + 1)) say(`${name(b)} is not in full view`);
      if (seen.bottom <= seen.top) return;
      if (m && hit(m, seen)) say(`the menu covers ${name(b)}`);
      for (const o of buttons.slice(k + 1)) if (hit(seen, box(o))) say(`${name(b)} and ${name(o)} overlap`);
    });
    const ov = s.querySelector('.seat-ov:not(.hidden)');
    if (m && ov) {
      const o = box(ov), css = getComputedStyle(ov), turned = s.classList.contains('rot');
      const w = ['Top', 'Right', 'Bottom', 'Left'].map((k) => parseFloat(css[`border${k}Width`]));
      const [t, rt, b, l] = turned ? [w[2], w[3], w[0], w[1]] : w;
      if (hit(m, { left: o.left + l, right: o.right - rt, top: o.top + t, bottom: o.bottom - b })) say('the menu covers the open sheet');
    }
  });
  return out;
});

// The turn of a running game, confirmed by everybody.
async function startTurns(gm, players) {
  await call(gm, 'admin:table', { action: 'autofill' });
  await call(gm, 'admin:turn', { action: 'fixOrder' });
  const { turn } = await nextState(gm, (st) => st.turn.status === 'confirm');
  for (const id of turn.order) await call(players.find((x) => x.id === id).socket, 'player:confirmOrder', { ok: true });
}

for (const n of [2, 3, 4, 7, 8]) {
  test(`table in the app: ${n} seats, nothing covers anything`, { skip }, () => run(async ({ srv, gm, open }) => {
    await call(gm, 'admin:settings', { parts: { attack: true }, turnTimer: 120, language: 'de' });
    const players = await joinPlayers(srv, n);
    const st = await nextState(gm, (x) => x.players.length === n);
    for (const [i, x] of players.entries()) await call(x.socket, 'player:update', { name: `${LONG} ${i}`, color: st.players[i].color, avatar: st.players[i].avatar });
    const { p, f } = await open(players);
    const bad = [];
    const all = n > 4 ? LARGE : [...PHONES, ...LARGE];
    const check = async (what, theme = 'woodcut', sizes = all) => {
      for (const size of sizes) {
        await resize(p, size);
        await f.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
        bad.push(...(await problems(f)).map((x) => `${what}, ${theme}, ${size.join('x')}: ${x}`));
      }
    };
    await f.waitForSelector(`.seat:nth-child(${n})[data-mode="wait"]`);
    await rotate(f, Array.from({ length: n }, (_, i) => i < n / 2)); // the first half turned, the others upright
    await check('lobby');
    await call(gm, 'admin:start');
    await f.waitForSelector(`.seat:nth-child(${n})[data-mode="game"]`);
    await startTurns(gm, players);
    await f.waitForSelector('.seat .s-end');
    await call(gm, 'admin:life', { id: players[n - 1].id, delta: 88 }); // three digits
    for (const theme of ['woodcut', 'fantasy', 'collective']) {
      await call(gm, 'admin:settings', { theme });
      await f.waitForFunction((t) => document.documentElement.dataset.theme === t, theme);
      await f.evaluate(() => document.fonts.ready);
      await call(players[0].socket, 'player:life', { delta: 1 });
      await call(players[1].socket, 'player:roll', { kind: 'coin' });
      await f.waitForSelector('.seat:nth-child(1) .undo-btn:not(.off)');
      await f.waitForSelector('.s-dice:not(:empty)');
      await f.evaluate(() => { VL.UNDO_BTN_MS = VL.ROLL_LINE_MS = 1e9; }); // both stay
      await check('turn, undo and roll', theme, theme === 'woodcut' ? all : all.slice(0, 2));
    }
    if (n > 2) { // no attack button with more than two players on the device
      assert.equal(await f.locator('.s-atk:visible').count(), 0);
      return assert.deepEqual(bad, []);
    }
    await call(players[0].socket, 'player:attack', { to: players[1].id, dmg: 12, cmd: 0, slot: 1 });
    await f.waitForSelector('.seat:nth-child(1) .atk-withdraw');
    await f.waitForSelector('.seat:nth-child(2) .blk-card');
    await check('attack', 'collective', PHONES);
    await call(gm, 'admin:settings', { theme: 'woodcut' });
    await call(players[1].socket, 'player:attackCancel', { id: gm.last.attacks[0].id });
    await f.waitForSelector('.seat:nth-child(1) .atk-asked');
    await f.waitForFunction(() => document.documentElement.dataset.theme !== 'collective');
    await check('asked to cancel');
    assert.deepEqual(bad, []);
  }));
}

test('table: Undo and a roll move no button, in a browser and in the app', { skip }, () => run(async ({ srv, gm, open }) => {
  await call(gm, 'admin:settings', { parts: { attack: true }, animations: false });
  const players = await joinPlayers(srv, 4);
  await call(gm, 'admin:start');
  for (const [app, sizes] of [[false, [[390, 844]]], [true, [[360, 640]]]]) {
    const { p, f } = await open(players, { app });
    await f.waitForFunction(() => document.querySelectorAll('.seat[data-mode="game"]').length === 4); // every seat has its own connection
    assert.equal(await f.locator('.table-bar').isVisible(), true, 'the dice directly, and in the app the round button');
    for (const size of sizes) {
      await resize(p, size);
      await f.waitForFunction(() => !document.querySelector('.undo-btn:not(.off)') && !document.querySelector('.s-dice:not(:empty)'), null);
      const boxes = () => f.$$eval('.lbtn, .g-life, .s-cmd, .s-atk', (els) => els.map((e) => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight].join()));
      const was = await boxes();
      await f.evaluate(() => { VL.UNDO_BTN_MS = VL.ROLL_LINE_MS = 1500; });
      await waitFor(async () => (await call(players[1].socket, 'player:roll', { kind: 'd20' })).ok, 9000); // the server limits rolls
      await call(players[0].socket, 'player:life', { delta: 1 });
      await f.waitForSelector('.seat:nth-child(1) .undo-btn:not(.off)');
      await f.waitForSelector('.seat:nth-child(3) .s-dice:not(:empty)');
      assert.deepEqual(await boxes(), was, `${app ? 'app' : 'browser'} ${size.join('x')}`);
    }
  }
}));

test('table: a change draws every panel once, not once per seat', { skip }, () => run(async ({ srv, gm, open }) => {
  const players = await joinPlayers(srv, 4);
  await call(gm, 'admin:start');
  const { p, f } = await open(players);
  await f.waitForSelector('.seat:nth-child(4)[data-mode="game"]');
  await p.waitForTimeout(500);
  await f.evaluate(() => { const real = VL.lifeHtml; window.drawn = 0; VL.lifeHtml = (...a) => { drawn++; return real(...a); }; });
  await call(players[0].socket, 'player:life', { delta: -1 });
  await f.waitForFunction(() => /39/.test(document.querySelector('.seat:nth-child(1) .g-life').textContent));
  await p.waitForTimeout(500); // the same state on the other connections
  assert.equal(await f.evaluate(() => drawn), 4);
}));

test('table: "I play two commanders" is in the lobby only with commander damage', { skip }, () => run(async ({ srv, gm, open }) => {
  const players = await joinPlayers(srv, 2);
  const { f } = await open(players);
  const box = f.locator('.seat:nth-child(1) [data-act="partner"]');
  await box.waitFor();
  await call(gm, 'admin:settings', { parts: { cmd: false } });
  await box.waitFor({ state: 'hidden' });
}));

test('table in the app: one round button is there in every phase, with the menu in its circle', { skip }, () => run(async ({ srv, gm, open }) => {
  const players = await joinPlayers(srv, 2);
  const { p, f } = await open(players);
  await f.waitForSelector('.seat:nth-child(2)[data-mode="wait"]');
  const bar = () => f.$$eval('.table-bar > button', (els) => els.filter((b) => b.getClientRects().length).map((b) => b.dataset.bar || (b.hasAttribute('data-app-menu') ? 'menu' : b.matches('.bar-start') ? 'start' : b.matches('.radial-centre') ? 'centre' : b.matches('.bar-dice') ? 'bar-dice' : b.className)));
  assert.deepEqual(await bar(), ['start', 'centre'], 'Start beside the one button; the rest waits in the circle');
  assert.equal(await f.locator('.table-bar .radial-centre').getAttribute('aria-expanded'), 'false');
  assert.equal(await f.locator('.table-bar .radial-centre').getAttribute('aria-label'), 'Actions', 'the centre button is not a second menu');
  await f.tap('.table-bar .radial-centre');
  assert.deepEqual(await bar(), ['menu', 'start', 'centre', 'add'], 'open: the menu and add a player in the circle');
  assert.equal(await f.locator('.table-bar .radial-centre').getAttribute('aria-expanded'), 'true');
  assert.equal((await f.locator('.table-bar .app-menu').textContent()).trim(), 'Menu', 'the symbol with its word');
  await f.tap('.table-bar .app-menu');
  assert.equal(await p.evaluate(() => calls.length), 1);
  await call(gm, 'admin:start');
  await f.waitForSelector('.seat:nth-child(2)[data-mode="game"]');
  assert.deepEqual(await bar(), ['centre'], 'in a game again only the one button');
  await f.tap('.table-bar .radial-centre');
  assert.deepEqual(await bar(), ['menu', 'centre', 'bar-dice'], 'the menu and the dice in a game, in the circle');
  const c = await f.locator('.table-bar .radial-centre').boundingBox();
  assert.ok(Math.abs(c.x + c.width / 2 - 195) < 2 && Math.abs(c.y + c.height / 2 - 422) < 2, 'the centre button where the panels meet');
  await f.tap('.table-bar .app-menu');
  const [, r] = await p.evaluate(() => calls);
  assert.ok(Math.abs(r.x + r.width / 2 - (c.x + c.width / 2)) > 44 || Math.abs(r.y + r.height / 2 - (c.y + c.height / 2)) > 44, 'the menu item sits on the circle around it');
}));

test('table: the question of a seat shows Cancel as strong as the answer', { skip }, () => run(async ({ srv, open }) => {
  const { f } = await open(await joinPlayers(srv, 4), { size: [360, 640] });
  await f.waitForSelector('.seat:nth-child(4)[data-mode="wait"]');
  await f.tap('.seat:nth-child(1) [data-act="leave"]');
  const [no, yes] = await f.$$eval('.seat:nth-child(1) .seat-card .btn', (els) => els.map((b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), css: b.className }; }));
  assert.ok(no.h >= 44 && Math.abs(no.h - yes.h) <= 1 && Math.abs(no.w - yes.w) <= 1, JSON.stringify([no, yes]));
  assert.doesNotMatch(no.css, /ghost|link/);
}));

test('player page in the app: one menu button on every screen, clear of the rest', { skip }, () => run(async ({ srv, gm, open }) => {
  const menus = (f) => f.$$eval('[data-app-menu]', (els) => els.filter((b) => b.getClientRects().length).map((b) => {
    const r = b.getBoundingClientRect();
    const covers = [...document.querySelectorAll('button, input, a, summary, h1, .g-name-text')].filter((o) => o !== b && o.getClientRects().length).filter((o) => {
      const range = document.createRange(); range.selectNodeContents(o);
      const q = o.matches('h1') ? range.getBoundingClientRect() : o.getBoundingClientRect();
      return q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top;
    }).map((o) => o.id || o.className || o.textContent);
    return { in: b.parentElement.className.split(' ')[0] || b.parentElement.tagName, size: [r.width, r.height], left: r.left, text: b.textContent.trim(), covers };
  }));
  const { f } = await open([], { size: [360, 640] });
  await f.waitForSelector('#joinScreen:not(.hidden)');
  const [join, ...more] = await menus(f);
  assert.deepEqual([more.length, join.size[1], join.left, join.text, join.covers], [0, 44, 8, 'Menu', []]);
  await f.fill('#nameInput', LONG);
  await f.tap('#joinBtn');
  await f.waitForSelector('#waitScreen:not(.hidden)');
  assert.deepEqual((await menus(f)).map((m) => [m.left, m.text, m.covers]), [[8, 'Menu', []]]);
  // Editing: Cancel beside Save, as large.
  await f.tap('#editBtn');
  const [no, yes] = await f.$$eval('.join-bar .btn', (els) => els.map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.top)]; }));
  assert.deepEqual(no, yes);
  await f.tap('#cancelEdit');
  await call(gm, 'admin:start');
  await f.waitForSelector('#gameScreen:not(.hidden)');
  assert.deepEqual((await menus(f)).map((m) => [m.in, m.text, m.covers]), [['g-head', '', []]]);
  assert.equal(await f.$eval('#gameScreen .g-head > :first-child', (el) => el.getAttribute('data-app-menu')), 'start', 'on the left, as on the other pages');
  // The page of one seat of the table has it in its bar.
  const seat = await open([{ token: 'a' }, { token: 'b' }], { path: '/play?seat=2' });
  await seat.f.waitForSelector('#seatBar .app-menu');
  assert.deepEqual((await menus(seat.f)).map((m) => [m.in, m.text, m.covers]), [['seat-bar', 'Menu', []]]);
}));

test('in a browser neither page has a menu button, and no emoji is left on the buttons', { skip }, () => run(async ({ srv, gm, open }) => {
  await call(gm, 'admin:settings', { parts: { attack: true }, turnTimer: 60 });
  const players = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  await startTurns(gm, players);
  const table = await open(players, { app: false });
  await table.f.waitForSelector('.seat .s-combat');
  await table.f.tap('.seat:nth-child(1) .s-cmd');
  await table.f.waitForSelector('.seat-sheet [data-act="drn-open"]');
  const one = await open([players[0]], { app: false });
  await one.f.waitForSelector('#gameScreen:not(.hidden)');
  for (const { f } of [table, one]) {
    assert.equal(await f.locator('[data-app-menu]').count(), 0);
    assert.deepEqual(await f.$$eval('button', (els) => els.filter((b) => /[\u2694\u{1FA78}\u{1F3B2}\u21B6\u27F2\u{1F3F3}]/u.test(b.textContent)).map((b) => b.outerHTML)), []);
  }
  for (const [sel, icon] of [['.seat-flip', 'turn-seat'], ['.undo-btn', 'undo'], ['.s-atk', 'attack'], ['[data-act="drn-open"]', 'drain']]) assert.ok(await table.f.locator(`.seat ${sel} .ico-${icon}`).count(), sel);
  for (const [sel, icon] of [['#rerollName', 'd6'], ['#diceBtn', 'd6'], ['#drnBtn', 'drain'], ['#atkBtn', 'attack'], ['#undoBtn', 'undo']]) assert.equal(await one.f.locator(`${sel} .ico-${icon}`).count(), 1, sel);
}));
