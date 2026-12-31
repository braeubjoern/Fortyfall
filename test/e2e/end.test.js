// The end of a game: the dialog on the phones and on the table, the way to the main menu, the buttons on the TV.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const B = require('./browser-kit');
const M = require('./mobile-kit');

const { skip } = B;
const down = async (f, n = 8) => { for (let i = 0; i < n; i++) await f.locator('[data-d="-5"]:visible').first().click(); };
// In the window, and not cut off at the sides.
const inView = (box, size) => box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height;

test('phone: the end of a game opens the statistics, for the winner and the others', { skip }, () => B.run(async () => {
  const [a, b, gm] = [await B.phone('Anna'), await B.phone('Ben'), await B.console_()];
  await B.join(a, 'Anna');
  await B.join(b, 'Ben');
  await B.start(gm);
  await b.waitForSelector('#gameScreen:not(.hidden)');
  assert.equal(await b.locator('#endSheet').isVisible(), false);
  await down(b);
  for (const p of [a, b]) {
    await p.locator('#endSheet').waitFor();
    assert.match(await p.locator('#endBody .win-name').innerText(), /Anna/);
    assert.equal(await p.locator('#endBody .rec-ranks li').count(), 2);
    assert.equal(await p.locator('#endBody .rec-line').count(), 2);
    assert.equal(await p.locator('#endMenu').isVisible(), false, 'a browser has no main menu');
    assert.ok(inView(await p.locator('#endBack').boundingBox(), p.viewportSize()), 'the way out is in view');
    assert.ok(await p.locator('.end-card').evaluate((e) => e.scrollWidth <= e.clientWidth), 'nothing sticks out');
  }
  // Landscape phones: every button in view, and the statistics keep room to scroll.
  const was = b.viewportSize();
  for (const size of [{ width: 667, height: 331 }, { width: 844, height: 390 }]) {
    await b.setViewportSize(size);
    const buttons = await b.locator('#endSheet .end-acts > button:visible').all();
    assert.ok(buttons.length >= 1, 'the way back');
    for (const btn of buttons) assert.ok(inView(await btn.boundingBox(), size), `${JSON.stringify(size)}: a button is cut off`);
    assert.ok((await b.locator('.end-scroll').boundingBox()).height >= 100, 'the statistics keep about 100 px');
  }
  await b.setViewportSize(was);
  await b.click('#endBack');
  assert.equal(await b.locator('#endSheet').isVisible(), false);
  await gm.locator('button:visible', { hasText: 'D6' }).first().click(); // another update does not open it again
  await b.waitForTimeout(400);
  assert.equal(await b.locator('#endSheet').isVisible(), false, 'only once per game');
  await b.click('#gWin .win-more');
  await b.locator('#endSheet').waitFor();
  await b.keyboard.press('Escape');
  await b.click('[data-d="5"]');
  await a.locator('#endSheet').waitFor({ state: 'hidden' });
  await b.locator('#gWin').waitFor({ state: 'hidden' }); // the game goes on
}));

test('app, one device: the statistics on the table, and the main menu without a question', { skip }, () => M.run(async () => {
  const size = { width: 390, height: 844 };
  const p = await M.phone('table', { native: M.FAKE_LAN, viewport: size });
  await M.open(p);
  await M.playGame(p, ['Anna', 'Ben']);
  const f = M.frame(p);
  await down(f);
  await f.locator('#endSheet').waitFor();
  const [menu, back] = [await f.locator('#endMenu').boundingBox(), await f.locator('#endBack').boundingBox()];
  assert.ok(inView(menu, size) && inView(back, size));
  assert.deepEqual([menu.width, menu.height], [back.width, back.height], 'both ways are equally large');
  await f.locator('#endBack').click();
  await f.locator('.s-status .win-more').first().click();
  await f.locator('#endMenu').click();
  await p.locator('#start').waitFor();
  assert.equal(await p.locator('#dlgYes').isVisible(), false);
  await p.locator('#continue').waitFor();
}));

test("app, a server's page: the main menu asks the app by its address", { skip }, () => B.run(async () => {
  const p = await B.page('guest', { ...B.devices['iPhone 13'], userAgent: `${B.devices['iPhone 13'].userAgent} FortyfallApp/1` });
  const gm = await B.console_();
  await B.join(p, 'Anna');
  const b = await B.phone('Ben');
  await B.join(b, 'Ben');
  await B.start(gm);
  await b.waitForSelector('#gameScreen:not(.hidden)');
  await down(b);
  await p.locator('#endMenu').waitFor();
  const asked = [];
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Page.enable');
  cdp.on('Page.frameRequestedNavigation', (e) => asked.push(e.url));
  await p.click('#endMenu');
  await p.waitForTimeout(300);
  assert.deepEqual(asked, ['fortyfall-app://leave']);
}));

test('Android TV: the remote starts the next game or stops the server, only on its own server', { skip }, () => B.run(async () => {
  const tv = await B.page('tv', { viewport: { width: 1920, height: 1080 }, userAgent: 'Mozilla/5.0 (Linux; Android 11) FortyfallTV/0.5.0' });
  await tv.addInitScript(() => { window.stops = 0; window.FortyfallTv = { stopServer() { window.stops += 1; } }; });
  const plain = await B.page('dash', { viewport: { width: 1280, height: 720 } });
  await tv.goto(B.srv.url + '/dash');
  await plain.goto(B.srv.url + '/dash');
  assert.equal(await tv.locator('#stopBtn').isVisible(), true, 'the lobby has the stop button');
  assert.equal(await tv.locator('#backHint').isVisible(), true);
  assert.equal(await plain.locator('#stopBtn').isVisible(), false);
  await tv.click('#stopBtn');
  assert.equal(await tv.evaluate(() => window.stops), 1);
  const [a, b, gm] = [await B.phone('Anna'), await B.phone('Ben'), await B.console_()];
  await B.join(a, 'Anna');
  await B.join(b, 'Ben');
  await B.start(gm);
  await b.waitForSelector('#gameScreen:not(.hidden)');
  assert.equal(await tv.locator('#stopBtn').isVisible(), true, 'the game has it too');
  assert.equal(await tv.locator('#winActs').isVisible(), false);
  await down(b);
  await tv.waitForFunction(() => document.activeElement.id === 'winAgain');
  // The win card is still animating in, so wait for the animations to finish before measuring.
  await tv.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
  assert.ok(inView(await tv.locator('#winActs').boundingBox(), tv.viewportSize()));
  assert.equal(await plain.locator('#winActs').isVisible(), false);
  await tv.keyboard.press('Tab');
  await tv.keyboard.press('Enter');
  assert.equal(await tv.evaluate(() => window.stops), 2);
  await tv.focus('#winAgain');
  await tv.keyboard.press('Enter');
  await tv.locator('#winner').waitFor({ state: 'hidden' });
  assert.equal(await tv.evaluate(() => document.activeElement.id), 'reloadBtn');
  await b.waitForFunction(() => document.querySelector('#gLife').textContent.trim() === '40');
  const again = (page) => page.evaluate(() => new Promise((done) => { io().emit('tv:again', {}, done); }));
  assert.deepEqual(await again(plain), { error: 'err.notRunning' }, 'only once a game is won');
}, { env: { FORTYFALL_TV: '1' } }));

test('tv:again is refused on a server that does not run on a TV', { skip }, () => B.run(async () => {
  const p = await B.page('dash');
  await p.goto(B.srv.url + '/dash');
  assert.deepEqual(await p.evaluate(() => new Promise((done) => { io().emit('tv:again', {}, done); })), { error: 'err.noAdmin' });
}));
