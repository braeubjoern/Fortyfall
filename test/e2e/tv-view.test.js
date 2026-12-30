// The dashboard on a TV: the turn badge and the top bar are readable from the sofa, and a saved game waiting for the game master shows a sentence.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, admin, call, nextState, joinPlayers } = require('../helpers');
const { srv, skip, run, page } = require('./browser-kit');

// Overlap test in the page: the turn badge against the name, the markers and the life number of its tile.
const layout = (dash) => dash.evaluate(() => {
  const rect = (el) => el.getBoundingClientRect();
  const text = (el) => { const g = document.createRange(); g.selectNodeContents(el); return rect(g); };
  const hit = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
  const bar = document.querySelector('.turn-info');
  const out = { badgeFont: 0, barFont: 0, barLines: 0, problems: [] };
  const badge = document.querySelector('.tile .badge.turn');
  out.badgeFont = parseFloat(getComputedStyle(badge).fontSize);
  out.barFont = parseFloat(getComputedStyle(bar).fontSize);
  out.barLines = Math.round(rect(bar).height / parseFloat(getComputedStyle(bar).lineHeight));
  for (const tile of document.querySelectorAll('.tile')) {
    const tb = rect(tile);
    const others = [...tile.querySelectorAll('.tile-name, .tile-mk, .tile-tax'), tile.querySelector('.life')];
    const b = tile.querySelector('.badge.turn');
    if (!b) continue;
    if (rect(b).right > tb.right || rect(b).bottom > tb.bottom) out.problems.push('turn badge outside its tile');
    for (const el of others) {
      const r = el.classList.contains('life') ? text(el) : rect(el);
      if (hit(rect(b), r)) out.problems.push('turn badge covers ' + el.className);
    }
  }
  return out;
});

// The turn badge and the top bar on a 1920x1080 TV, and on a small laptop window with no overlap.
for (const [w, h, n] of [[1920, 1080, 4], [1920, 1080, 8], [1366, 768, 8]]) {
  test(`TV ${w}x${h} with ${n} players: the turn badge and the top bar are readable, nothing overlaps`, { skip }, () => run(async () => {
    const dash = await page('dashboard', { viewport: { width: w, height: h } });
    const players = await joinPlayers(srv, n);
    const gm = await admin(srv);
    await call(gm, 'admin:settings', { turnTimer: 120 }); // the turn clock runs, as in a real game
    await call(gm, 'admin:start', {});
    await call(gm, 'admin:table', { action: 'autofill' });
    await call(gm, 'admin:turn', { action: 'fixOrder' });
    await nextState(gm, (st) => st.turn && st.turn.status === 'confirm');
    // the seating is confirmed in turn order, starting player first
    for (const id of gm.last.turn.order) await call(players.find((p) => p.id === id).socket, 'player:confirmOrder', { ok: true });
    await nextState(gm, (st) => st.turn && st.turn.status === 'running');
    await dash.goto(srv.url + '/dash');
    await dash.waitForSelector('.badge.turn', { state: 'attached' });
    await dash.waitForTimeout(400); // the timer ticks and the layout settles
    const r = await layout(dash);
    assert.deepEqual(r.problems, []);
    assert.equal(await dash.locator('.badge.turn').count(), 1, 'one player is on turn');
    if (w === 1920) {
      assert.ok(r.badgeFont >= 40, `turn badge font ${r.badgeFont}px, at least 40px on a 1920x1080 TV`);
      assert.ok(r.barFont >= 30, `top bar turn info font ${r.barFont}px, at least 30px on a 1920x1080 TV`);
    }
    assert.equal(r.barLines, 1, 'the top bar turn info stays on one line');
  }));
}

test('TV: a saved game waiting for the game master shows one sentence instead of the seats', { skip }, async () => {
  // a game is saved, the server restarts: the state waits for the game master
  const s1 = await startServer();
  await joinPlayers(s1, 2);
  await call(await admin(s1), 'admin:start', {});
  await s1.stop();
  await run(async () => {
    const dash = await page('dashboard', { viewport: { width: 1920, height: 1080 } });
    await dash.goto(srv.url + '/dash');
    await dash.waitForSelector('#lobbyHint.restore');
    assert.match(await dash.locator('#lobbyHint').innerText(), /A saved game is waiting\. The game master continues it on the console \(\/admin\)\./);
    assert.equal(await dash.locator('#lobbyCount').innerText(), '', 'no 0 / 8');
    assert.equal(await dash.locator('#lobbyList li').count(), 0, 'no empty seats');
    assert.ok((await dash.locator('#lobbyHint').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))) >= 40, 'a large sentence');
    assert.ok(!/\bP1\b|\bP2\b/.test(await dash.locator('body').innerText()), 'the names of the saved game stay hidden');
  }, { dir: s1.dir });
});

test('TV lobby: the game master code is labelled and large, all of it on screen with 8 players', { skip }, () => run(async () => {
  await joinPlayers(srv, 8);
  const dash = await page('dashboard', { viewport: { width: 1920, height: 1080 } });
  await dash.goto(srv.url + '/dash');
  await dash.waitForSelector('#lobbyList li .name');
  await dash.waitForSelector('.lead-card:not(.hidden) #leadQr svg');
  assert.match(await dash.locator('.lead-card h3').innerText(), /^(Game master: scan here|Spielleitung: hier scannen)$/);
  const [big, lead] = await Promise.all([dash.locator('#qr').boundingBox(), dash.locator('#leadQr').boundingBox()]);
  assert.ok(lead.width / big.width > 0.4, `${lead.width} of ${big.width}`);
  const fits = await dash.evaluate(() => document.querySelector('#lobby').getBoundingClientRect().bottom <= innerHeight && document.documentElement.scrollHeight <= innerHeight);
  assert.ok(fits, 'nothing below the screen');
}));
