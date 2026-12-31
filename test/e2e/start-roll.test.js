// The roll for the start in the browser: phones, dashboard and one device for everybody. SHOTS=<folder> keeps pictures.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { srv, skip, run, page, phone, console_, join, start } = require('./browser-kit');

const shot = (p, name) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });

test('phones and dashboard: everybody rolls, all dice stay until the one who begins is known', { skip }, () => run(async () => {
  const dash = await page('dash', { viewport: { width: 1280, height: 720 }, draw: true });
  await dash.goto(srv.url + '/dash');
  const gm = await console_();
  const ps = [];
  for (const n of ['Anna', 'Ben', 'Chris']) { const p = await phone(n, { draw: true }); await join(p, n); ps.push(p); }
  await start(gm);
  for (const p of ps) await p.waitForSelector('.start-roll .sr-btn:not(.hidden)');
  await shot(ps[0], 'phone-1');
  assert.equal(await dash.locator('.sr-cell').count(), 3);
  assert.equal(await dash.locator('.sr-btn').isVisible(), false);

  await ps[0].click('.sr-btn');
  await ps[0].waitForSelector('.sr-die .die');
  // The die turns on: the element of the running animation is kept between updates.
  await ps[0].evaluate(() => { document.querySelector('.sr-die .die').dataset.same = '1'; });
  assert.equal(await ps[0].locator('.sr-btn').isVisible(), false);
  await dash.waitForSelector('.sr-die .die');
  await ps[1].click('.sr-btn');
  await ps[0].waitForFunction(() => document.querySelectorAll('.sr-die .die').length === 2);
  assert.equal(await ps[0].locator('.sr-die .die[data-same]').count(), 1);
  await ps[0].waitForTimeout(1700);
  await shot(ps[0], 'phone-2');
  await shot(ps[2], 'phone-3');
  // Ties are possible: roll as long as there is a button.
  while (!(await dash.locator('.start-roll.done').count())) {
    for (const p of ps) if (await p.locator('.sr-btn').isVisible()) await p.click('.sr-btn');
    await dash.waitForTimeout(200);
  }
  await ps[2].waitForSelector('.start-roll.done');
  await shot(dash, 'dash-done');
  await shot(ps[2], 'phone-done');
  assert.equal(await dash.locator('.sr-die .die').count(), 3, 'all dice are still there');
  const colors = await dash.locator('.sr-cell').evaluateAll((els) => els.map((e) => e.style.getPropertyValue('--c')));
  assert.equal(new Set(colors).size, 3, 'each in the colour of its player');
  const winner = await dash.locator('.sr-cell.win .sr-name').innerText();
  assert.match(await ps[2].locator('.sr-label').innerText(), new RegExp(winner, 'i'));
  await dash.waitForSelector('.start-roll', { state: 'hidden' });
  await ps[0].click('.start-roll.done').catch(() => {}); // a tap closes it, if it is still open
  await ps[0].waitForSelector('.start-roll', { state: 'hidden' });
  await ps[0].click('.lbtn[data-d="-1"]');
}, { startMode: 'roll' }));

test('one device: every panel has its own die and button, the leave question lies above', { skip }, () => run(async () => {
  const p = await page('table', { viewport: { width: 390, height: 844 }, hasTouch: true, draw: true });
  await p.goto(srv.url + '/play');
  await p.click('#quickBox summary');
  await p.click('#quickCount .btn:text-is("4")');
  await p.click('#quickGo');
  await p.locator('.seat .sr-btn:not(.hidden)').nth(3).waitFor();
  await shot(p, 'table-1');
  assert.equal(await p.locator('.bar-dice').isVisible(), false, 'no other dice while the start is rolled');
  await p.locator('.seat .sr-leave').first().click();
  await p.locator('.seat [data-act="ask-no"]').click();
  const cut = await p.locator('.seat .sr-btn').evaluateAll((els) => els.filter((e) => { const b = e.getBoundingClientRect(), s = e.closest('.seat').getBoundingClientRect(); return b.top < s.top - 1 || b.bottom > s.bottom + 1 || b.left < s.left - 1 || b.right > s.right + 1; }).length);
  assert.equal(cut, 0, 'the buttons fit into their panels');
  let first = true;
  while (!(await p.locator('.seat .start-roll.done').count())) {
    for (const b of await p.locator('.seat .sr-btn').all()) if (await b.isVisible()) await b.click();
    if (first) await p.waitForTimeout(400);
    if (first) await shot(p, 'table-2');
    first = false;
    await p.waitForTimeout(200);
  }
  await shot(p, 'table-done');
  assert.equal(await p.locator('.seat .sr-cell.win').count(), 1);
  await p.locator('.seat .start-roll:not(.hidden)').first().waitFor({ state: 'detached', timeout: 6000 }).catch(() => {});
  await p.waitForFunction(() => !document.querySelector('.start-roll:not(.hidden)'));
  await p.evaluate(() => { const c = document.querySelector('.radial-centre'); if (c && c.getClientRects().length) c.click(); }); // open the circle, if there is one
  await p.waitForSelector('.bar-dice', { state: 'visible' });
}, { startMode: 'roll' }));
