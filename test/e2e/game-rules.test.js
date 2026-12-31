// The pages show only the parts of a game that are on, use the steps of the game for the life buttons, show the
// goal beside the life total, offer City's blessing and keep Undo in place.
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

// A server with n joined players and the settings; the game is started. open(path, tokens) gives a page.
async function run(n, settings, fn) {
  const srv = await startServer();
  const ctxs = [];
  const errors = [];
  try {
    const gm = await admin(srv);
    const players = await joinPlayers(srv, n);
    const r = await call(gm, 'admin:settings', settings);
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok((await call(gm, 'admin:start')).ok);
    const open = async (path, tokens, size = [360, 740]) => {
      const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, hasTouch: true, isMobile: true, locale: 'en-US' });
      ctxs.push(ctx);
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(srv.url + '/about');
      await p.evaluate((list) => {
        if (list.length > 1) localStorage.setItem('vl-seats', JSON.stringify(list.map((_, i) => String(i + 1))));
        list.forEach((token, i) => localStorage.setItem(i ? `vl-token-${i + 1}` : 'vl-token', token));
      }, tokens);
      await p.goto(srv.url + path);
      return p;
    };
    await fn({ srv, gm, players, open });
  } finally {
    for (const c of ctxs) await c.close();
    await srv.stop();
  }
  assert.deepEqual(errors, []);
}

const shown = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).length, sel);
const texts = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()), sel);

test('Lorcana on the player page: goal, one step, no Magic parts', { skip }, () => run(2, { format: 'lorcana' }, async ({ players, open }) => {
  const p = await open('/play', [players[0].token]);
  await p.waitForSelector('#gLife');
  assert.equal((await p.textContent('#gLife')).replace(/\s+/g, ' ').trim(), '0 Goal 20');
  assert.deepEqual(await texts(p, '.lbtn'), ['−1', '+1']);
  assert.equal(await shown(p, '#cmdPanel, #gMk, #gDead, #atkBtn'), 0);
  assert.equal(await shown(p, '#diceBtn'), 1); // dice stay on in this mode
  await p.click('.lbtn.plus');
  await p.waitForFunction(() => document.getElementById('gLife').textContent.trim().startsWith('1'));
  assert.equal((await p.textContent('#gLife')).replace(/\s+/g, ' ').trim(), '1 Goal 20');
}));

test('Lorcana on the table and the dashboard', { skip }, () => run(2, { format: 'lorcana' }, async ({ players, open }) => {
  const t = await open('/play', players.map((x) => x.token));
  await t.waitForFunction(() => document.querySelectorAll('.s-life .g-life').length === 2); // both seats have joined
  assert.equal(await shown(t, '.s-life .lbtn'), 4); // two seats, one pair each
  assert.deepEqual(await texts(t, '.s-life .g-life').then((l) => l.map((x) => x.replace(/\s+/g, ' '))), ['0 Goal 20', '0 Goal 20']);
  assert.equal(await shown(t, '.s-status.g-dead'), 0);
  const d = await open('/dash', []);
  await d.waitForSelector('.tile .life');
  assert.deepEqual(await texts(d, '.tile .life').then((l) => l.map((x) => x.replace(/\s+/g, ' '))), ['0 Goal 20', '0 Goal 20']);
  assert.equal(await shown(d, '.tile .cmds .cmd:not(.ctr), .tile .tile-tax, .tile .tile-mk'), 0);
  assert.equal(await shown(d, '.tile.dead'), 0);
}));

test('steps 1 and 10: two pairs on the player page, the table and the console', { skip }, () => run(2, { format: 'commander', steps: [1, 10] }, async ({ players, gm, open }) => {
  const p = await open('/play', [players[0].token]);
  await p.waitForSelector('#gLife');
  assert.deepEqual(await texts(p, '.lbtn'), ['−10', '−1', '+1', '+10']);
  await p.click('.lbtn.plus[data-s="2"]');
  await p.waitForFunction(() => document.getElementById('gLife').textContent.trim() === '50');
  const t = await open('/play', players.map((x) => x.token));
  await t.waitForFunction(() => document.querySelectorAll('.s-life .g-life').length === 2); // both seats have joined
  assert.equal(await shown(t, '.s-life .lbtn'), 8);
  // the game master changes the steps: the open page follows
  await call(gm, 'admin:settings', { steps: [5, null] });
  await p.waitForFunction(() => document.querySelectorAll('.lbtn').length === 2);
  assert.deepEqual(await texts(p, '.lbtn'), ['−5', '+5']);
}));

test('only the parts that are on: a game with every part off has no More button and Undo fills the row', { skip }, () => run(2, {
  format: 'custom', parts: { cmd: false, tax: false, poison: false, monarch: false, initiative: false, blessing: false, counters: false, dice: false, drain: false, concede: false },
}, async ({ players, open }) => {
  const t = await open('/play', players.map((x) => x.token));
  await t.waitForSelector('.s-acts');
  assert.equal(await shown(t, '.s-cmd'), 0);
  const w = await t.evaluate(() => { const a = document.querySelector('.s-acts'); const u = a.querySelector('.undo-btn'); return [u.getBoundingClientRect().width, a.getBoundingClientRect().width]; });
  assert.ok(w[0] > w[1] * 0.6, `Undo is ${w[0]} of ${w[1]} wide`);
  await t.evaluate(() => { const c = document.querySelector('.radial-centre'); if (c && c.getClientRects().length) c.click(); }); // open the circle first, if there is one
  assert.equal(await shown(t, '.bar-dice'), 0);
  const p = await open('/play', [players[0].token]);
  await p.waitForSelector('#gLife');
  assert.equal(await shown(p, '#cmdPanel, #ctrPanel, #gMk, #diceBtn, #diceLine, #concedeBtn'), 0);
}));

test('City\'s blessing: player page, table sheet and dashboard', { skip }, () => run(2, { format: 'commander' }, async ({ players, gm, open }) => {
  const has = async (i) => { const s = await nextState(gm, (x) => x.players.length === 2); return s.players[i].blessing; };
  const p = await open('/play', [players[0].token]);
  await p.waitForSelector('[data-mk="blessing"]');
  await p.click('[data-mk="blessing"]');
  await waitFor(async () => (await has(0)) === true);
  await p.waitForSelector('[data-mk="blessing"].on');
  await p.waitForSelector('#gName .mk-i');
  const d = await open('/dash', []);
  await d.waitForSelector('.tile .tile-mk');
  const t = await open('/play', players.map((x) => x.token));
  await t.waitForSelector('.s-cmd');
  await t.click('.seat .s-cmd');
  await t.click('.seat-sheet [data-mk="blessing"]'); // the first seat is this player: gives it up
  await waitFor(async () => (await has(0)) === false);
  await p.waitForSelector('[data-mk="blessing"]:not(.on)');
  await p.click('[data-mk="blessing"]');
  await waitFor(async () => (await has(0)) === true);
}));

test('Undo is always there: dimmed and disabled until there is something to undo', { skip }, () => run(2, { format: 'commander' }, async ({ players, open }) => {
  const p = await open('/play', [players[0].token]);
  await p.waitForSelector('#undoBtn');
  const state = () => p.evaluate(() => { const b = document.getElementById('undoBtn'); return [b.getClientRects().length > 0, b.disabled, b.classList.contains('off'), Number(getComputedStyle(b).opacity)]; });
  const [seen, off, dim, opacity] = await state();
  assert.deepEqual([seen, off, dim], [true, true, true]);
  assert.ok(opacity < 1);
  await p.click('.lbtn.plus[data-s="1"]');
  await p.waitForFunction(() => !document.getElementById('undoBtn').disabled);
  await p.click('#undoBtn');
  await p.waitForFunction(() => document.getElementById('gLife').textContent.trim() === '40');
  await p.waitForFunction(() => document.getElementById('undoBtn').disabled);
}));
