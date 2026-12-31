// The dialogs of the player page (public/play.js): real <dialog> elements, which of them can be dismissed and how, and
// their buttons in view on small screens, here and in the panels of the table.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, admin, call, joinPlayers, nextState, launch } = require('../helpers');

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

const PHONES = [[390, 844], [844, 390], [667, 375], [360, 640]];
const LONG = 'Tapir mit sehr langem Namen';

// Runs fn({ p, gm, players }) in a running game of n players. p shows the page of the first one, or the table with all.
async function run(n, fn, { table = false, size = [390, 844], settings = {}, name = LONG, clock = false } = {}) {
  const srv = await startServer();
  const errors = [];
  let ctx;
  try {
    const gm = await admin(srv);
    await call(gm, 'admin:settings', { parts: { attack: true }, turnTimer: 120, animations: false, ...settings });
    const players = await joinPlayers(srv, n);
    const st = await nextState(gm, (x) => x.players.length === n);
    for (const [i, x] of players.entries()) await call(x.socket, 'player:update', { name: `${name} ${i}`, color: st.players[i].color, avatar: st.players[i].avatar });
    ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, hasTouch: true, isMobile: true, locale: 'en-US' });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    if (clock) await p.clock.install(); // the page's own clock, moved on below
    await p.goto(srv.url + '/about');
    await p.evaluate((tokens) => {
      if (tokens.length > 1) localStorage.setItem('vl-seats', JSON.stringify(tokens.map((_, i) => String(i + 1))));
      tokens.forEach((token, i) => localStorage.setItem(i ? `vl-token-${i + 1}` : 'vl-token', token));
    }, (table ? players : players.slice(0, 1)).map((x) => x.token));
    await p.goto(srv.url + '/play');
    await call(gm, 'admin:start');
    await p.waitForSelector(table ? `.seat:nth-child(${n})[data-mode="game"]` : '#gameScreen:not(.hidden)');
    if (clock) await p.clock.fastForward(61000); // time is up on this page, the server keeps its own minute
    await fn({ p, gm, players });
  } finally {
    if (ctx) await ctx.close();
    await srv.stop();
  }
  assert.deepEqual(errors, []);
}

const isOpen = (p, id) => p.locator(`#${id}`).evaluate((d) => d.open && d.matches(':modal'));
const opened = (p, id) => p.waitForSelector(`#${id}[open]`);
const closed = (p, id) => p.waitForSelector(`#${id}:not([open])`, { state: 'attached' });
const focus = (p) => p.evaluate(() => document.activeElement.id || document.activeElement.className);
const attack = (from, to, dmg = 7, cmd = 0) => call(from.socket, 'player:attack', { to: to.id, dmg, cmd, slot: 1 });
// The seating order is asked: resolves to its state.
async function askOrder(gm) {
  await call(gm, 'admin:table', { action: 'autofill' });
  await call(gm, 'admin:turn', { action: 'fixOrder' });
  return nextState(gm, (st) => st.turn.status === 'confirm');
}
// Has everybody before `me` confirm the order, so that `me` is asked.
async function confirmUpTo(gm, players, me) {
  const { turn } = await askOrder(gm);
  for (const id of turn.order) {
    if (id === me.id) return;
    await call(players.find((x) => x.id === id).socket, 'player:confirmOrder', { ok: true });
  }
}

test('attack, drain and roll sheet: every way out, and the focus comes back', { skip }, () => run(3, async ({ p }) => {
  for (const [id, button, cancel] of [['atkSheet', 'atkBtn', '[data-atk-act="cancel"]'], ['drnSheet', 'drnBtn', '[data-drn-act="cancel"]'], ['diceSheet', 'diceBtn', '#diceCancel']]) {
    for (const [what, act] of [
      ['Cancel', () => p.click(`#${id} ${cancel}`)],
      ['Escape', () => p.keyboard.press('Escape')],
      ['beside the sheet', () => p.mouse.click(5, 5)],
      ['back button of the app', () => p.evaluate(() => VL.closeLayer())],
      ['closed by the system', () => p.locator(`#${id}`).evaluate((d) => d.close())],
    ]) {
      await p.click(`#${button}`);
      await opened(p, id);
      assert.equal(await isOpen(p, id), true);
      assert.ok(await p.locator(`#${id}`).getAttribute('aria-label') || await p.locator(`#${id}`).getAttribute('aria-labelledby'), 'it has a name');
      await act();
      await closed(p, id);
      assert.equal(await focus(p), button, `${id}: ${what}`);
      await p.waitForTimeout(30);
      assert.equal(await isOpen(p, id), false, `${id}: ${what}, it stays closed`);
    }
    assert.equal(await p.evaluate(() => VL.closeLayer()), false, 'nothing is open');
    // A press that began in the sheet does not close it.
    await p.click(`#${button}`);
    const box = await p.locator(`#${id} .dice-card`).boundingBox();
    await p.mouse.move(box.x + 20, box.y + 20);
    await p.mouse.down();
    await p.mouse.move(5, 5);
    await p.mouse.up();
    assert.equal(await isOpen(p, id), true);
    await p.keyboard.press('Escape');
    await closed(p, id);
  }
}));

test('block question: no way to dismiss it, the way to the menu and back stays free', { skip }, () => run(2, async ({ p, gm, players: [me, other] }) => {
  await attack(other, me);
  await opened(p, 'blkBox');
  assert.equal(await p.locator('#blkBox').getAttribute('role'), 'alertdialog');
  assert.equal(await focus(p), 'atk-btn blk-confirm');
  await p.locator('#blkBox [data-blk="block"][data-d="1"]').click();
  for (let i = 0; i < 4; i++) await p.keyboard.press('Escape');
  await p.mouse.click(5, 5);
  assert.equal(await p.evaluate(() => VL.closeLayer()), false, 'back goes on to the app');
  assert.equal(await p.evaluate(() => { document.documentElement.style.overflow = 'hidden'; const free = VL.swipeFree(document.getElementById('blkBox')); document.documentElement.style.overflow = ''; return free; }), true, 'the swipe opens the menu of the app');
  await p.waitForTimeout(50);
  assert.equal(await isOpen(p, 'blkBox'), true);
  // The system closes it without asking (Android, second press): it is there again, with what was entered.
  await p.locator('#blkBox').evaluate((d) => d.close());
  await opened(p, 'blkBox');
  assert.equal(await p.textContent('#blkBox [data-blk-val="block"]'), '1');
  assert.equal(await focus(p), 'atk-btn blk-confirm');
  // Nothing under it can be used.
  await p.locator('#atkBtn').evaluate((b) => b.focus());
  assert.notEqual(await focus(p), 'atkBtn');
  await call(other.socket, 'player:attackWithdraw', { id: gm.last.attacks[0].id });
  await closed(p, 'blkBox');
}));

test('an attack comes over an open sheet, and behind a question of the page', { skip }, () => run(2, async ({ p, players: [me, other] }) => {
  await p.click('#atkBtn');
  await p.click('#atkSheet [data-atk="dmg"][data-d="1"]');
  await attack(other, me);
  await opened(p, 'blkBox');
  assert.equal(await p.evaluate(() => VL.closeLayer()), false);
  assert.equal(await isOpen(p, 'atkSheet'), true, 'back does not reach below the block question');
  await p.click('#blkBox [data-blk-act="confirm"]');
  await closed(p, 'blkBox');
  assert.equal(await p.textContent('#atkSheet [data-atk-val="dmg"]'), '2', 'the sheet below is as it was');
  await p.click('#atkSheet [data-atk-act="cancel"]');
  // The question first, then the attack.
  await p.click('#concedeBtn');
  await p.waitForSelector('.vl-dialog[open]');
  await attack(other, me);
  await p.waitForFunction(() => /attacks you/.test(document.querySelector('#blkCard').textContent));
  assert.equal(await isOpen(p, 'blkBox'), false);
  await p.click('.vl-dialog [data-answer="no"]');
  await opened(p, 'blkBox');
}));

test('seating order: only an answer closes it, the way to the menu and back stays free', { skip }, () => run(3, async ({ p, gm, players }) => {
  await p.click('#atkBtn');
  await confirmUpTo(gm, players, players[0]);
  await opened(p, 'confirmBox');
  // It lies under a sheet that is open already.
  await p.click('#atkSheet [data-atk-act="cancel"]');
  await closed(p, 'atkSheet');
  for (let i = 0; i < 3; i++) await p.keyboard.press('Escape');
  await p.mouse.click(5, 5);
  await p.waitForTimeout(50);
  assert.equal(await isOpen(p, 'confirmBox'), true);
  assert.equal(await p.evaluate(() => VL.closeLayer()), false, 'back goes on to the app');
  assert.equal(await p.evaluate(() => { const d = document.getElementById('confirmBox'); document.documentElement.style.overflow = 'hidden'; const free = VL.swipeFree(d); document.documentElement.style.overflow = ''; return free; }), true, 'the swipe opens the menu of the app');
  await p.keyboard.press('Enter');
  assert.equal(gm.last.turn.confirmed, gm.last.turn.order.indexOf(players[0].id), 'no answer by a stray Enter');
  // "Not correct" asks again; No leads back.
  await p.click('#confirmNo');
  await p.click('.vl-dialog [data-answer="no"]');
  assert.equal(await isOpen(p, 'confirmBox'), true);
  await p.click('#confirmYes');
  await closed(p, 'confirmBox');
}));

test('no dialog stays open over another screen', { skip }, () => run(2, async ({ p, gm, players: [me, other] }) => {
  await p.click('#diceBtn');
  await attack(other, me);
  await opened(p, 'blkBox');
  await call(gm, 'admin:toLobby');
  await p.waitForSelector('#gameScreen.hidden', { state: 'attached' });
  await p.waitForTimeout(50);
  assert.equal(await p.locator('dialog[open]').count(), 0);
}));

// The buttons of each open card that are not in full view, or lower than 44 px.
const hiddenButtons = (p, cards) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((c) => c.getClientRects().length).flatMap((c) => {
  const acts = [...c.querySelectorAll('.atk-actions button, .blk-acts button, .confirm-acts button, .dice-btn')];
  const o = c.getBoundingClientRect();
  return acts.filter((b) => {
    const r = b.getBoundingClientRect();
    const at = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return r.top < o.top - 0.5 || r.bottom > o.bottom + 0.5 || r.left < o.left - 0.5 || r.right > o.right + 0.5 || r.height < 43.5 || b.scrollWidth > b.clientWidth + 1 || !b.contains(at);
  }).map((b) => b.textContent.trim()).concat(acts.length ? [] : ['no buttons']);
}), cards);

for (const language of ['de', 'en']) {
  test(`player page: all buttons of a dialog are in view on a phone (${language})`, { skip }, () => run(6, async ({ p, gm, players }) => {
    const bad = [];
    const check = async (what, card) => {
      for (const [width, height] of PHONES) {
        await p.setViewportSize({ width, height });
        bad.push(...(await hiddenButtons(p, card)).map((b) => `${what} ${width}x${height}: ${b}`));
      }
    };
    await call(players[0].socket, 'player:partner', { on: true });
    await p.click('#diceBtn');
    await check('roll', '#diceSheet .dice-card');
    await p.click('#diceCancel');
    await p.click('#drnBtn');
    await check('drain', '#drnCard');
    await p.click('#drnSheet [data-drn-act="cancel"]');
    await p.click('#atkBtn');
    await p.click('#atkSheet [data-atk="cmd"][data-d="1"]');
    await check('attack', '#atkCard');
    await p.click('#atkSheet [data-atk-act="cancel"]');
    await p.evaluate(() => { VL.UNDO_BTN_MS = 1e9; });
    await call(players[0].socket, 'player:life', { delta: 1 });
    await attack(players[1], players[0], 15, 3);
    await p.waitForSelector('#blkBox .blk-undo');
    await check('block', '#blkCard');
    await call(players[0].socket, 'player:attackCancel', { id: gm.last.attacks[0].id });
    await p.waitForSelector('#blkBox .blk-asked');
    await check('asked to cancel', '#blkCard');
    await call(players[1].socket, 'player:attackWithdraw', { id: gm.last.attacks[0].id });
    await closed(p, 'blkBox');
    await confirmUpTo(gm, players, players[0]);
    await opened(p, 'confirmBox');
    await check('seating order', '.confirm-card');
    assert.deepEqual(bad, []);
  }, { settings: { language } }));
}

for (const n of [2, 3, 4]) {
  test(`table with ${n} seats: all buttons of the attack, the block and the order are in view, and the line of an open attack is whole`, { skip }, () => run(n, async ({ p, gm, players }) => {
    const bad = [];
    const last = players[n - 1];
    const seat = (i) => `.seat:nth-child(${i}) `;
    const check = async (what, cards) => {
      for (const theme of ['woodcut', 'fantasy', 'collective']) {
        await call(gm, 'admin:settings', { theme });
        await p.waitForFunction((t) => document.documentElement.dataset.theme === t, theme);
        await p.evaluate(() => document.fonts.ready);
        for (const [width, height] of PHONES) {
          await p.setViewportSize({ width, height });
          await p.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
          bad.push(...(await hiddenButtons(p, cards)).map((b) => `${what} ${theme} ${width}x${height}: ${b}`));
          bad.push(...(await p.$$eval('.atk-out-row:not(.atk-asked) .atk-line', (els) => els.filter((l) => l.scrollHeight > l.clientHeight + 1 || l.scrollWidth > l.clientWidth + 1).map((l) => l.textContent))).map((l) => `${what} ${theme} ${width}x${height}: cut "${l}"`));
          // Commands reads as a button: the text is in its middle, with the icon.
          bad.push(...(await p.$$eval('.s-cmd', (els) => els.filter((b) => b.getClientRects().length && getComputedStyle(b).justifyContent !== 'center').map(() => 'Commands is not centred'))));
        }
      }
    };
    await p.evaluate(() => { VL.UNDO_BTN_MS = 1e9; });
    await call(last.socket, 'player:life', { delta: 1 });
    if (n === 2) { // the attack button needs at most two players on the device
      await p.click(`${seat(1)}.s-atk`);
      await check('attack sheet', '.seat .atk-sheet');
      await p.click('.atk-sheet [data-atk-act="cancel"]');
      await attack(players[0], last, 15, 3);
      await p.waitForSelector(`${seat(n)}.blk-undo`);
      await check('block', '.seat .blk-card');
      await call(last.socket, 'player:attackCancel', { id: gm.last.attacks[0].id });
      await p.waitForSelector(`${seat(n)}.blk-asked`);
      await check('asked to cancel', '.seat .blk-card');
      await call(players[0].socket, 'player:attackWithdraw', { id: gm.last.attacks[0].id });
    }
    await askOrder(gm);
    await p.waitForSelector('.seat .order-card');
    await check('seating order', '.seat .order-card');
    assert.deepEqual(bad, []);
  }, { table: true, size: [667, 375], settings: { language: 'de' } }));
}

// Time is up with no winner (no turn timer, so the question is due at once): the shared table asks, in German.
// Esc closes the question on this device, and it is not asked again on this page. The answer is covered by switch-clock.test.js.
test('time is up: the shared table asks whether to keep playing, and Esc only closes it here', { skip }, () => run(2, async ({ p }) => {
  await p.waitForSelector('dialog.vl-dialog[open] [data-answer="on"]', { timeout: 10000 });
  assert.match(await p.textContent('dialog.vl-dialog[open]'), /Noch hat niemand gewonnen\. Weiterspielen\?/);
  assert.equal(await p.locator('dialog.vl-dialog[open] .btn.primary').count(), 2, 'both answers look alike');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(1500);
  assert.equal(await p.locator('dialog.vl-dialog[open]').count(), 0, 'closed, and not asked again on this page');
}, { table: true, size: [360, 740], clock: true, settings: { language: 'de', turnTimer: null, opts: { matchTime: 1 } } }));
