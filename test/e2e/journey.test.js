// The way through an evening: from the console into the game, the draw on the phones, the next game, and the ways out.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const B = require('./browser-kit');
const M = require('./mobile-kit');

const { skip } = B;
const down = async (f, n = 8) => { for (let i = 0; i < n; i++) await f.locator('[data-d="-5"]:visible').first().click(); };
const shot = async (p, name) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); } };

test('app, hosting: the start leads to the own seat, and the console has a way back', { skip }, () => M.run(async () => {
  const p = await M.phone('host', { native: M.FAKE_LAN });
  await M.lanGame(p);
  await shot(p, 'host-lobby');
  await M.frame(p).locator('#hostJoin').click();
  await M.frame(p).locator('#nameInput').fill('Nadine');
  await M.frame(p).locator('#joinBtn').click();
  await M.frame(p).locator('#toStart').click();
  await M.frame(p).locator('#tabGame.in-lobby').waitFor({ state: 'attached' });
  assert.match(await M.frame(p).locator('#toGame').getAttribute('class'), /hidden/, 'nothing to go back to yet'); // the class: the styles may load late
  await M.frame(p).locator('[data-do="start"]').click();
  await M.frame(p).locator('#gameScreen').waitFor();
  assert.equal(await M.frame(p).locator('#gameLeave').isVisible(), false, 'the app has its menu');
  await M.go(p, 'settings');
  const back = M.frame(p).locator('#toGame');
  await back.waitFor();
  await shot(p, 'host-console');
  await back.click();
  await M.frame(p).locator('#gameScreen').waitFor();
}));

test('app: a link works before its page has finished loading', { skip }, () => M.run(async () => {
  const p = await M.phone('host', { native: M.FAKE_LAN });
  await p.route('**/slow.png', () => {}); // never answered: no page gets its load event
  await p.route('**/play', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, body: (await r.text()).replace('</body>', '<img src="/slow.png" alt=""></body>') });
  });
  await M.lanGame(p);
  await M.frame(p).locator('#hostJoin').click();
  await M.frame(p).locator('#nameInput').fill('Nadine');
  await M.frame(p).locator('#joinBtn').click();
  await M.frame(p).locator('#toStart').click();
  await M.at(p, '/admin');
  assert.equal(await p.locator('iframe.page-view').count(), 2, 'the page of the seat stays beside it');
}));

test('phones: the draw of the starting player runs there too, and a tap shows the result', { skip }, () => B.run(async () => {
  const [a, b, gm] = [await B.phone('Anna', { draw: true }), await B.phone('Ben'), await B.console_()];
  await B.join(a, 'Anna');
  await B.join(b, 'Ben');
  assert.match(await a.locator('#waitScreen .lead-link a').getAttribute('href'), /admin/);
  await shot(a, 'wait');
  await B.start(gm);
  await a.locator('#draw').waitFor();
  await shot(a, 'draw');
  await a.locator('#draw').click();
  assert.ok(await a.locator('#draw.done').isVisible());
  assert.match(await a.locator('#drawName').innerText(), /Anna|Ben/);
  await shot(a, 'draw-done');
  await a.locator('#draw').click();
  assert.equal(await a.locator('#draw').isVisible(), false);
  await b.locator('#draw').waitFor({ state: 'hidden' });
  await a.reload();
  await a.locator('#gameScreen').waitFor();
  assert.equal(await a.locator('#draw').isVisible(), false, 'not again after a reload');

  // undo shows how long it is possible, and the parts are explained
  await a.locator('[data-d="-5"]').click();
  await a.waitForFunction(() => Number(document.querySelector('#undoBtn').style.getPropertyValue('--left')) > 0);
  await a.locator('#gHelp button').click();
  assert.match(await a.locator('#gHelp').innerText(), /Monarch/);

  // out for good, with a question
  await a.locator('#gameLeave').click();
  await a.getByRole('button', { name: 'Cancel' }).last().click();
  assert.ok(await a.locator('#gameScreen').isVisible());
  await a.locator('#gameLeave').scrollIntoViewIfNeeded();
  await shot(a, 'game-foot');
  await a.locator('#gameLeave').click();
  await a.locator('dialog[open] .danger, dialog[open] .primary').last().click();
  await a.locator('#closedScreen').waitFor();
}));

test('browser, one device: the next game and the end without the game master', { skip }, () => B.run(async () => {
  const p = await B.page('table', { viewport: { width: 820, height: 1180 }, hasTouch: true });
  await p.goto(B.srv.url + '/play');
  await p.click('#quickBox summary');
  await p.selectOption('#quickMode', 'brawl');
  assert.deepEqual(await p.locator('#quickCount button').allInnerTexts(), ['2'], 'Brawl for two');
  await p.click('#quickGo');
  await p.locator('.seat [data-act="cmd"]').first().click();
  await shot(p, 'table-sheet');
  const sheet = p.locator('.seat-sheet').first();
  await sheet.locator('[data-act="help"]').click();
  await p.locator('.seat-ov').first().evaluate((e) => { e.scrollTop = e.scrollHeight; });
  const [head, ov] = await p.evaluate(() => ['.seat-sheet .sheet-head', '.seat-ov'].map((s) => document.querySelector(s).getBoundingClientRect().toJSON())); // both at the same moment
  assert.ok(head.y >= ov.y - 1 && head.y + head.height <= ov.y + ov.height + 1, 'the close button stays in view');
  await shot(p, 'table-sheet-end');
  await sheet.locator('.sheet-close').click();
  await down(p, 6);
  await p.locator('#endSheet').waitFor();
  await shot(p, 'end');
  await p.click('#endAgain');
  await p.locator('#endSheet').waitFor({ state: 'hidden' });
  await p.locator('#draw').waitFor({ state: 'hidden' });
  await down(p, 6);
  await p.locator('#endSheet').waitFor();
  await p.click('#endQuit');
  await p.locator('#joinScreen').waitFor();
  assert.ok(await p.locator('#quickBox').isVisible(), 'everything is free again');
}));

test('table: the own rules come first at the start', { skip }, () => B.run(async () => {
  const gm = await B.console_();
  const p = await B.page('table', { viewport: { width: 820, height: 1180 } });
  await B.join(p, 'Anna');
  await p.locator('.seat-add:visible').click();
  await p.fill('#nameInput', 'Ben');
  await p.click('#joinBtn');
  await p.locator('.bar-start').click();
  await shot(p, 'table-start');
  await p.locator('.start-mode').first().click();
  await p.locator('.seat[data-mode="game"]').first().waitFor();
  assert.equal(await gm.locator('#toGame').isVisible(), false, 'nobody plays on the device of the console');
}));
