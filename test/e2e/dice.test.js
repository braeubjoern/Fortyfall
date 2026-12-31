// Dice and coin: the roll on phone, dashboard and shared phone.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, admin, call, nextState, joinPlayers } = require('../helpers');
const { srv, skip, run, page, phone, console_, join, tab, start } = require('./browser-kit');

// The draw of the starting player comes first: a tap shows the result, another one closes it.
const drawn = (...pages) => Promise.all(pages.map(async (p) => {
  await p.waitForSelector('#draw:not(.hidden)');
  await p.evaluate(() => { const ov = document.querySelector('#draw'); for (let i = 0; i < 2 && !ov.classList.contains('hidden'); i++) ov.click(); });
}));

test('dice: a roll from the phone shows on the dashboard', { skip }, () => run(async () => {
  const dash = await page('dashboard', { viewport: { width: 1600, height: 900 }, draw: true });
  await dash.goto(srv.url + '/dash');
  const gm = await console_();
  const anna = await phone('Anna', { draw: true });
  const ben = await phone('Ben', { draw: true });
  await join(anna, 'Anna');
  await join(ben, 'Ben');
  await start(gm);
  await anna.waitForSelector('#gameScreen:not(.hidden)');
  await ben.waitForSelector('#gameScreen:not(.hidden)');
  await drawn(dash, anna, ben);
  const shown = (who) => dash.waitForFunction((w) => {
    const ov = document.querySelector('#rollOv');
    return !ov.classList.contains('hidden') && ov.querySelector('.roll-by').textContent.includes(w) ? ov.querySelector('.roll-result').textContent : false;
  }, who, { timeout: 5000 }).then((h) => h.jsonValue());

  // No Planechase in this mode: no plane button, and no planar group in the dice sheet.
  assert.equal(await anna.isHidden('#planeBtn'), true);
  // Anna rolls a d20 through the sheet, which closes afterwards.
  await anna.click('#diceBtn');
  await anna.waitForSelector('#diceSheet[open]');
  assert.equal(await anna.locator('#diceSheet .plane-group').count(), 0);
  await anna.click('#diceSheet [data-roll="d20"]');
  await anna.waitForSelector('#diceSheet:not([open])', { state: 'attached' });
  // The die turns on her phone too, which then shows the same result as the dashboard.
  await anna.waitForSelector('#diceResult .die-d20.spin');
  // The big die flies over her phone and Ben's, not only over the dashboard; the roll button is off meanwhile.
  await anna.waitForSelector('#rollOv:not(.hidden) #rollPic .die-d20.toss');
  await ben.waitForSelector('#rollOv:not(.hidden) #rollPic .die-d20.toss');
  assert.equal(await anna.$eval('#rollOv', (el) => getComputedStyle(el).pointerEvents), 'none', 'the picture takes no taps');
  await anna.waitForFunction(() => document.querySelector('#diceBtn').disabled);
  await ben.waitForFunction(() => document.querySelector('#diceBtn').disabled);
  const n = Number(await shown('Anna'));
  assert.ok(n >= 1 && n <= 20, `d20 result ${n}`);
  await anna.waitForFunction((r) => {
    const el = document.querySelector('#diceResult');
    return !el.querySelector('.spin') && el.textContent === `Anna rolled: ${r}`;
  }, n);
  // Escape closes the sheet without rolling.
  await anna.click('#diceBtn');
  await anna.waitForSelector('#diceSheet[open]');
  await anna.keyboard.press('Escape');
  await anna.waitForSelector('#diceSheet:not([open])', { state: 'attached' });

  // Ben rolls a coin once Anna's roll is over: Anna's phone shows his roll.
  await ben.waitForFunction(() => !document.querySelector('#diceBtn').disabled, null, { timeout: 6000 });
  await ben.click('#diceBtn');
  await ben.click('#diceSheet [data-roll="coin"]');
  // While a roll runs the roll button is off on every phone; it comes back when it is over.
  await ben.waitForFunction(() => /Ben/.test(document.querySelector('#diceResult').textContent));
  await ben.waitForFunction(() => document.querySelector('#diceBtn').disabled);
  await anna.waitForFunction(() => document.querySelector('#diceBtn').disabled);
  await ben.waitForFunction(() => !document.querySelector('#diceBtn').disabled, null, { timeout: 6000 });
  assert.match(await shown('Ben'), /^(Heads|Tails)$/);
  assert.equal(await dash.textContent('#rollOv .roll-by'), 'Ben flipped a coin');
  await anna.waitForFunction(() => /Ben/.test(document.querySelector('#diceResult').textContent));
  // Nothing stays on the dashboard.
  await dash.waitForSelector('#rollOv.hidden', { state: 'attached', timeout: 7000 });
  // The phone's result line goes away by itself.
  await anna.waitForFunction(() => document.querySelector('#diceResult').textContent.trim() === '', null, { timeout: 7000 });

  // The console rolls a coin as the game master.
  await tab(gm, 'game');
  await gm.click('[data-roll="coin"]');
  await dash.waitForFunction(() => {
    const ov = document.querySelector('#rollOv');
    return !ov.classList.contains('hidden') && /GM/.test(ov.querySelector('.roll-by').textContent);
  }, null, { timeout: 5000 });
}));

test('dice: restoring a saved session does not replay its old roll', { skip }, () => run(async () => {
  const gm = await admin(srv);
  const [a] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  assert.deepEqual(await call(a.socket, 'player:roll', { kind: 'd20' }), { ok: true });
  await nextState(gm, (st) => st.roll && st.roll.by === a.id);
  await srv.stop();
  const fs = require('fs');
  const file = require('path').join(srv.dir, 'state.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.roll.at -= 60000; // the session was saved a minute after the roll
  fs.writeFileSync(file, JSON.stringify(saved));

  Object.assign(srv, await startServer({ dir: srv.dir })); // run() stops this one
  const dash = await page('dashboard', { viewport: { width: 1600, height: 900 }, draw: true });
  await dash.goto(srv.url + '/dash');
  await dash.waitForSelector('#lobby:not(.hidden)');
  await dash.evaluate(() => {
    const ov = document.querySelector('#rollOv');
    window.rollShown = false;
    new MutationObserver(() => { if (!ov.classList.contains('hidden')) window.rollShown = true; }).observe(ov, { attributes: true });
  });
  const gm2 = await admin(srv);
  assert.deepEqual(await call(gm2, 'admin:restore', { restore: true }), { ok: true });
  await dash.waitForSelector('#board:not(.hidden)');
  // A roll waiting for the start-player draw would come right after it.
  if (await dash.isVisible('#draw')) await drawn(dash);
  await dash.waitForTimeout(400);
  assert.equal(await dash.evaluate(() => window.rollShown), false, 'the old roll is not animated');
}));

test('dice: a shared phone has one button for the table', { skip }, () => run(async () => {
  const gm = await console_();
  const dash = await page('dashboard', { viewport: { width: 1600, height: 900 }, draw: true });
  await dash.goto(srv.url + '/dash');
  const p = await phone('shared', { draw: true });
  await join(p, 'Anna');
  await p.click('#waitScreen .seat-add');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  await p.click('#seatBar a');
  await p.click('.seat:nth-child(2) [data-act="join"]');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  await p.fill('#nameInput', 'Ben');
  await p.click('.swatch:not(.taken) >> nth=0');
  await p.click('#joinBtn');
  await p.waitForSelector('.seat:nth-child(2)[data-mode="wait"]');
  await start(gm);
  await p.waitForSelector('.seat:nth-child(2)[data-mode="game"]');
  await drawn(dash, p);
  await p.click('.seat:nth-child(2) [data-act="cmd"]');
  assert.equal(await p.locator('.seat [data-roll]').count(), 0, 'none in the panels');
  await p.click('.seat:nth-child(2) .sheet-close');
  if (await p.locator('.radial-centre:visible').count()) await p.click('.radial-centre'); // the dice sits in the circle (with one action it is the button itself)
  await p.click('.bar-dice');
  const [vw, vh, card] = await p.evaluate(() => [innerWidth, innerHeight, document.querySelector('#diceSheet .dice-card').getBoundingClientRect()]);
  assert.ok(Math.abs(card.top + card.bottom - vh) < 3 && Math.abs(card.left + card.right - vw) < 3, 'the dialog is in the middle of the screen');
  await p.click('#diceSheet [data-roll="d6"]');
  // The picture shows on the table too, and the button is off while it rolls.
  await p.waitForSelector('#rollOv:not(.hidden) #rollPic .die-d6');
  await p.waitForFunction(() => document.querySelector('.bar-dice').disabled);
  await dash.waitForFunction(() => {
    const ov = document.querySelector('#rollOv');
    return !ov.classList.contains('hidden') && /Table/.test(ov.querySelector('.roll-by').textContent) && /^[1-6]$/.test(ov.querySelector('.roll-result').textContent);
  }, null, { timeout: 8000 });
}));

test('dice: no replay after a reload, the sheet has a clear Cancel, names are escaped', { skip }, () => run(async () => {
  const dash = await page('dashboard', { viewport: { width: 1600, height: 900 }, draw: true });
  await dash.goto(srv.url + '/dash');
  const gm = await console_();
  const name = '<b>Bo</b>';
  const bo = await phone('Bo', { draw: true });
  await join(bo, name);
  await start(gm);
  await bo.waitForSelector('#gameScreen:not(.hidden)');
  await drawn(dash, bo);

  // Cancel: labelled and at least as tall as a roll button; closes the sheet without rolling.
  await bo.click('#diceBtn');
  await bo.waitForSelector('#diceSheet[open]');
  const cancel = await bo.locator('#diceCancel');
  assert.match(await cancel.textContent(), /Cancel/);
  const hc = (await cancel.boundingBox()).height;
  const hr = (await bo.locator('#diceSheet [data-roll="d6"]').boundingBox()).height;
  assert.ok(hc >= hr - 1, `cancel ${hc}px vs roll ${hr}px`);
  await cancel.click();
  await bo.waitForSelector('#diceSheet:not([open])', { state: 'attached' });

  // A roll shows the name escaped.
  await bo.click('#diceBtn');
  await bo.click('#diceSheet [data-roll="d6"]');
  await dash.waitForFunction(() => {
    const by = document.querySelector('#rollOv .roll-by');
    return !document.querySelector('#rollOv').classList.contains('hidden') && by.textContent.includes('<b>Bo</b>') && !by.querySelector('b');
  }, null, { timeout: 8000 });
  await dash.waitForSelector('#rollOv.hidden', { state: 'attached', timeout: 7000 });

  // A reload (like a reconnect) does not replay the old roll.
  await dash.reload();
  await dash.waitForSelector('.tile');
  await dash.waitForTimeout(800);
  assert.ok(await dash.$eval('#rollOv', (el) => el.classList.contains('hidden')), 'no overlay after reload');
}));
