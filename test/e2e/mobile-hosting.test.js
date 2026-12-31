// The phone app hosts for other phones: start, interruptions, notices, and phones over the network.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const { pathToFileURL } = require('url');
const { COLORS } = require('../helpers');
const AVATARS = require('../../public/avatars.js');
const {
  app, skip, ROOT, run, phone, frame, at, go, open, FAKE_LAN, IN_GAME, loaded, playGame, lifeOf, lifePlus, leave,
  lanGame, remote, stopped, starts, visible, held, devShell, netPhone,
} = require('./mobile-kit');

const lanSet = (p, values) => p.evaluate((v) => { Object.assign(window.FortyfallNative.lan, v); }, values);

// Joins the game from a phone page of the lan.
async function netJoin(p, url, name) {
  await p.goto(url);
  await p.waitForSelector('#joinScreen:not(.hidden)');
  await p.fill('#nameInput', name);
  await p.click('.swatch:not(.taken) >> nth=0');
  await p.click('#joinBtn');
  await p.waitForSelector('#waitScreen:not(.hidden)');
}

// The shell's console: the game master's buttons, inside the shell's frame.
const consoleOf = (shell) => frame(shell);

// Starts the game from the console of the shell, with direct attack on as the console sets it.
async function netStart(shell) {
  const c = consoleOf(shell);
  await c.locator('#adminView').waitFor({ state: 'visible' });
  await c.locator('#tab-rules').click();
  await c.locator('#setDirectAttack').check();
  await c.locator('#tab-game').click();
  await c.locator('#adminActions button.primary').first().click();
}

test('lan: the start is retried on another port, a permission error says what to do, remote phones are never local', { skip }, async () => {
  await run(async () => {
    const p = await phone('lan', { native: FAKE_LAN });
    await open(p);
    await p.evaluate(() => { window.FortyfallNative.lan.busy = [3000]; });
    await p.click('#lan');
    const calls = await p.evaluate(() => window.FortyfallNative.lan.calls.filter((c) => c[0] === 'start'));
    assert.deepEqual(calls.map((c) => c[1]), [3000, 3001], 'the next port after PORT');
    assert.equal(calls[0][2], 'lan');
    await frame(p).locator('#consoleJoinUrl').filter({ hasText: 'http://192.168.1.5:3001/play' }).waitFor();
    assert.ok(await frame(p).locator('#consoleQr svg').count() > 0, 'the QR code is shown');

    // a remote phone joins as a player, is not the admin, and its id is never local
    await p.evaluate(() => { const l = window.FortyfallNative.lan; l.listeners.open({ id: 'x1' }); });
    const sent = (p) => p.evaluate(() => window.FortyfallNative.lan.sent.map((s) => s.text));
    await p.evaluate(() => window.FortyfallNative.lan.listeners.message({ id: 'x1', text: JSON.stringify(['e', 'admin:auth', { pin: '1' }, 1]) }));
    await p.evaluate((join) => window.FortyfallNative.lan.listeners.message({ id: 'x1', text: JSON.stringify(['e', 'player:join', join, 2]) }), { name: 'Remote', color: COLORS[0], avatar: AVATARS.ids[0] });
    await p.evaluate(() => window.FortyfallNative.lan.listeners.open({ id: 'l1' }));
    await p.evaluate(() => window.FortyfallNative.lan.listeners.message({ id: 'l1', text: JSON.stringify(['e', 'admin:auth', { pin: '1' }, 3]) }));
    const answers = (await sent(p)).map((t) => JSON.parse(t)).filter((m) => m[0] === 'a');
    assert.deepEqual(answers.find((m) => m[1] === 1)[2], { ok: false }, 'a remote phone is not the admin');
    assert.deepEqual(answers.find((m) => m[1] === 3)[2], { ok: false }, 'a remote id l1 is not local');
    assert.equal(answers.find((m) => m[1] === 2)[2].ok, true, 'a remote phone joins as a player');

    // stopped: the notice, then Leave stops the other phones
    await p.evaluate(() => window.FortyfallNative.lan.listeners.stopped({ reason: 'x', message: 'y' }));
    await p.locator('#notice').waitFor({ state: 'visible' });
    await p.click('#noticeLeave');
    await p.locator('#dlgYes').click();
    await p.locator('#start').waitFor({ state: 'visible' });
    const names = await p.evaluate(() => window.FortyfallNative.lan.calls.map((c) => c[0]));
    assert.ok(names.includes('stop'), 'Leave calls stop');
  });
});

test('hosting: the phone that hosts joins below the large QR code, and gets back to the start from its seat', { skip }, async () => {
  await run(async () => {
    const p = await phone('host', { native: FAKE_LAN });
    await open(p);
    await p.click('#lan');
    const f = frame(p);
    await f.locator('#consoleQr svg').waitFor();
    for (const [width, height, least] of [[360, 640, 210], [390, 844, 280], [844, 390, 220], [820, 1180, 400]]) {
      await p.setViewportSize({ width, height });
      const at = `${width}x${height}`;
      const qr = await f.locator('#consoleQr').boundingBox();
      assert.ok(qr.width >= least && Math.abs(qr.width - qr.height) < 1, `${at}: ${JSON.stringify(qr)}`);
      if (height > width) assert.ok(Math.abs(qr.x + qr.width / 2 - width / 2) < 2, `${at}: in the middle`);
      const nav = await f.locator('#conTabs').boundingBox();
      for (const id of ['#hostJoin', '#shareBtn', '[data-do="start"]']) {
        const b = await f.locator(id).boundingBox();
        assert.ok(b.height >= 44 && b.x >= 0 && b.x + b.width <= width && b.y + b.height <= (height > width ? nav.y : height), `${at}: ${id} ${JSON.stringify(b)}`);
      }
    }
    await p.setViewportSize({ width: 390, height: 844 });
    assert.equal(await f.locator('#hostJoin').textContent(), 'Join yourself');
    await f.locator('#hostJoin').click();
    await at(p, '/play');
    await f.locator('#nameInput').fill('Host');
    await f.locator('#joinBtn').click();
    assert.equal(await f.locator('#waitGm').isVisible(), false, 'nobody to wait for');
    assert.equal(await f.locator('#toStart').textContent(), 'Options & start the round');
    await f.locator('#toStart').click();
    await at(p, '/admin');
    await f.locator('#hostJoin').filter({ hasText: 'My seat' }).waitFor();
    await f.locator('[data-do="start"]').click();
    await at(p, '/play'); // the game goes on at the own seat
    await f.locator('#gameScreen:visible').waitFor();
    await go(p, 'settings');
    await f.locator('#consoleHead:not([open])').waitFor();
  });
});

test('hosting: on this device only, the waiting screen has no way to a QR code', { skip }, async () => {
  await run(async () => {
    const p = await phone('device', { native: FAKE_LAN });
    await open(p);
    await p.click('#device');
    await frame(p).locator('#joinBtn').click();
    await frame(p).locator('#waitGm').waitFor({ state: 'visible' });
    assert.equal(await frame(p).locator('#toStart').isVisible(), false);
  });
});

test('a state for several phones goes to the native part once; what an earlier page left running is stopped first', { skip }, async () => {
  await run(async () => {
    const p = await phone('batch', { native: FAKE_LAN });
    await open(p);
    // The page may be loaded again while the native part still hosts (iOS ends the page's process under load).
    assert.deepEqual(await p.evaluate(() => window.FortyfallNative.lan.calls[0]), ['stop']);
    await p.click('#lan');
    await frame(p).locator('#adminView').waitFor({ state: 'visible' });
    const sent = await p.evaluate(async () => {
      const { lan } = window.FortyfallNative;
      for (const id of ['1', '2', '3']) lan.listeners.open({ id });
      await new Promise((r) => setTimeout(r, 50));
      lan.sent.length = 0;
      lan.listeners.message({ id: '1', text: '["e","display:hello",null,7]' });
      lan.listeners.message({ id: '2', text: '["p"]' });
      await new Promise((r) => setTimeout(r, 50));
      return lan.sent;
    });
    const states = sent.filter((m) => m.text.startsWith('["e","state"'));
    assert.deepEqual(states.map((m) => m.ids), [['1', '2', '3']]);
    assert.deepEqual(sent.filter((m) => m.text === '["p"]').map((m) => m.ids), [['2']]);
  });
});

test('lan: a permission error and a busy port range show their text on the start screen', { skip }, async () => {
  await run(async () => {
    const p = await phone('lan-err', { native: FAKE_LAN });
    await open(p);
    await p.evaluate(() => { window.FortyfallNative.lan.permission = true; });
    await p.click('#lan');
    await p.locator('#startMsg', { hasText: 'Allow it in the system settings' }).waitFor();
    await p.click('#startSettings');
    assert.equal(await p.evaluate(() => window.FortyfallNative.lan.calls.filter((c) => c[0] === 'openSettings').length), 1, 'the system settings are opened');
    await p.evaluate(() => { const l = window.FortyfallNative.lan; l.permission = false; l.busy = [3000, 3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009]; });
    await p.click('#lan');
    await p.locator('#startMsg', { hasText: 'Ports 3000 to 3009' }).waitFor();
    assert.equal(await p.locator('#startSettings').isVisible(), false, 'only a permission is given there');
    assert.equal(await p.locator('#lan').isDisabled(), false, 'the button works again');
  });
});

test('new lan game over a saved one: when the lan cannot start, the saved game is still there', { skip }, async () => {
  await run(async () => {
    const p = await phone('lan-keeps', { native: FAKE_LAN });
    await open(p);
    await playGame(p, ['Anna']);
    await lifePlus(p);
    const life = await lifeOf(p);
    await leave(p);
    await p.evaluate(() => { window.FortyfallNative.lan.permission = true; });
    await p.click('#lan');
    await p.locator('#dlgYes').click();
    await p.locator('#startMsg').filter({ hasText: 'not allowed' }).waitFor();
    assert.equal(await p.locator('#continue').isEnabled(), true);
    await p.click('#continue');
    await frame(p).locator(IN_GAME).first().waitFor({ state: 'visible' });
    assert.equal(await lifeOf(p), life);
    // The old error is not on the start screen after the next game.
    await leave(p);
    assert.equal(await p.locator('#startMsg').isVisible(), false);
  });
});

test('continue a lan game: when the lan cannot start, the game can go on on this device', { skip }, async () => {
  await run(async () => {
    const p = await phone('lan-continue', { native: FAKE_LAN });
    await open(p);
    await playGame(p, ['Anna']);
    await p.evaluate(() => localStorage.setItem('ff-mode', 'lan'));
    await leave(p);
    await p.evaluate(() => { window.FortyfallNative.lan.permission = true; });
    await p.click('#continue');
    await p.locator('#dlgText').filter({ hasText: 'not allowed' }).waitFor();
    await p.locator('#dlgNo').click();
    assert.equal(await p.locator('#start').isVisible(), true, 'Cancel stays on the start screen');
    assert.equal(await p.locator('#continue').isEnabled(), true);
    await p.click('#continue');
    await p.locator('#dlgYes').click();
    await frame(p).locator(IN_GAME).first().waitFor({ state: 'visible' });
    await leave(p);
    assert.equal(await p.evaluate(() => localStorage.getItem('ff-mode')), 'lan', 'the next time the other phones are tried again');
  });
});

test('after "stopped", starting again on another port shows the new address', { skip }, async () => {
  await run(async () => {
    const p = await phone('lan-again', { native: FAKE_LAN });
    await open(p);
    await p.click('#lan');
    await frame(p).locator('#consoleJoinUrl').filter({ hasText: ':3000/play' }).waitFor();
    await p.evaluate(() => {
      const { lan } = window.FortyfallNative;
      lan.busy = [3000];
      lan.listeners.stopped({ reason: 'x', message: '' });
    });
    await p.click('#noticeAgain');
    await frame(p).locator('#consoleJoinUrl').filter({ hasText: ':3001/play' }).waitFor();
    assert.equal(await p.locator('#notice').isVisible(), false);
  });
});

test('hosting: the console says that the app must stay open, in the page and not over it', { skip }, async () => {
  await run(async () => {
    const p = await phone('hint', { native: FAKE_LAN });
    await lanGame(p);
    await go(p, 'settings');
    const line = frame(p).locator('#keepOpen');
    await line.waitFor();
    assert.equal(await line.innerText(), 'Keep this app open: other phones can join only while it is open.');
  });
});

test('interrupted by the system: when the page is visible again the lan starts on the same port, and a line says so for a moment', { skip }, async () => {
  await run(async () => {
    const p = await phone('restart', { native: FAKE_LAN });
    await lanGame(p);
    await remote(p, 'x1');
    await visible(p, false);
    await stopped(p, 'system');
    assert.deepEqual(await starts(p), [3000], 'nothing starts while the page is hidden');
    await visible(p, true);
    await p.locator('#status').filter({ hasText: 'Other phones can join again' }).waitFor();
    assert.deepEqual(await starts(p), [3000, 3000], 'the same port again');
    await remote(p, 'x2');
    assert.equal(await p.locator('#status').isVisible(), true, 'the line does not depend on the connections');
    await p.locator('#status').waitFor({ state: 'hidden', timeout: 10000 });
  });
});

test('interrupted: the old port is taken, the next free one is used and the page shows the new address', { skip }, async () => {
  await run(async () => {
    const p = await phone('restart-port', { native: FAKE_LAN });
    await lanGame(p);
    await visible(p, false);
    await stopped(p, 'system');
    await lanSet(p, { busy: [3000] });
    await visible(p, true);
    await frame(p).locator('#consoleJoinUrl').filter({ hasText: ':3001/play' }).waitFor();
    assert.deepEqual(await starts(p), [3000, 3000, 3001]);
    assert.equal(await p.locator('#notice').isVisible(), false);
  });
});

test('interrupted: a page opened while the lan was off gets its QR code after the restart', { skip }, async () => {
  await run(async () => {
    const p = await phone('restart-qr', { native: FAKE_LAN });
    await lanGame(p);
    await go(p, 'players');
    await lanSet(p, { hold: true });
    await stopped(p, 'system');
    await held(p);
    await go(p, 'settings');
    await frame(p).locator('body.no-join').waitFor({ state: 'attached' });
    await p.evaluate(() => window.FortyfallNative.lan.release());
    await frame(p).locator('#consoleJoinUrl').filter({ hasText: ':3000/play' }).waitFor();
  });
});

test('interrupted again during the restart: the late start is stopped, and the lan runs after the next return', { skip }, async () => {
  await run(async () => {
    const p = await phone('restart-twice', { native: FAKE_LAN });
    await lanGame(p);
    await visible(p, false);
    await stopped(p, 'system');
    await lanSet(p, { hold: true });
    await visible(p, true);
    await held(p);
    await visible(p, false);
    await stopped(p, 'system');
    await p.evaluate(() => { const l = window.FortyfallNative.lan; l.hold = false; l.release(); });
    await p.waitForFunction(() => window.FortyfallNative.lan.running === false);
    assert.equal(await p.locator('#notice').isVisible(), false, 'no notice');
    await visible(p, true);
    await p.locator('#status').waitFor({ state: 'visible' });
    assert.equal(await p.evaluate(() => window.FortyfallNative.lan.running), true);
    // hidden again, and the start is refused there: the next return tries again
    await visible(p, false);
    await stopped(p, 'system');
    await lanSet(p, { network: true });
    await p.evaluate(() => { // visible for the start only, hidden when it is refused
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    });
    await p.waitForTimeout(200);
    assert.equal(await p.locator('#notice').isVisible(), false, 'refused while hidden: no notice');
    await lanSet(p, { network: false });
    await visible(p, true);
    await p.locator('#status').waitFor({ state: 'visible' });
  });
});

test('a game left while the lan restarts: the late start is stopped again', { skip }, async () => {
  await run(async () => {
    const p = await phone('restart-leave', { native: FAKE_LAN });
    await lanGame(p);
    await lanSet(p, { hold: true });
    await stopped(p, 'system');
    await held(p);
    await go(p, 'leave');
    await p.locator('#dlgYes').click();
    await p.locator('#start').waitFor({ state: 'visible' });
    await p.evaluate(() => window.FortyfallNative.lan.release());
    await p.waitForFunction(() => window.FortyfallNative.lan.running === false);
    await p.waitForTimeout(200);
    const calls = await p.evaluate(() => window.FortyfallNative.lan.calls);
    assert.equal(await p.evaluate(() => window.FortyfallNative.lan.running), false);
    assert.deepEqual(calls.filter((c) => c[0] === 'keepAwake').pop(), ['keepAwake', false]);
    assert.equal(await p.locator('#status').isVisible(), false);
  });
});

test('interrupted: a failed start shows the notice; a permission problem offers the settings, and nothing starts by itself after coming back', { skip }, async () => {
  await run(async () => {
    const p = await phone('restart-fail', { native: FAKE_LAN });
    await lanGame(p);
    await remote(p, 'x1');
    await visible(p, false);
    await p.evaluate(() => { window.FortyfallNative.lan.permission = true; });
    await stopped(p, 'system');
    await visible(p, true);
    await p.locator('#notice').waitFor({ state: 'visible' });
    assert.match(await p.locator('#noticeText').innerText(), /not allowed to use the local network/);
    assert.equal(await p.locator('#noticeAgain').isVisible(), true);
    assert.equal(await p.locator('#noticeLeave').isVisible(), true);
    await p.click('#noticeSettings');
    const calls = await p.evaluate(() => window.FortyfallNative.lan.calls.map((c) => c[0]));
    assert.equal(calls.filter((c) => c === 'openSettings').length, 1, 'the settings are opened');
    await visible(p, false);
    await visible(p, true);
    assert.deepEqual(await starts(p), [3000, 3000], 'coming back from the settings starts nothing by itself');
    await p.evaluate(() => { window.FortyfallNative.lan.permission = false; });
    await p.click('#noticeAgain');
    await p.locator('#notice').waitFor({ state: 'hidden' });
    await frame(p).locator('#consoleJoinUrl').filter({ hasText: ':3000/play' }).waitFor();
  });
});

test('interrupted: no network gives the hint about the phone\'s own hotspot, and no settings button', { skip }, async () => {
  await run(async () => {
    const p = await phone('restart-net', { native: FAKE_LAN });
    await lanGame(p);
    await remote(p, 'x1');
    await p.evaluate(() => { window.FortyfallNative.lan.network = true; });
    await visible(p, false);
    await stopped(p, 'system');
    await visible(p, true);
    await p.locator('#notice').waitFor({ state: 'visible' });
    assert.match(await p.locator('#noticeText').innerText(), /hotspot/);
    assert.equal(await p.locator('#noticeSettings').isVisible(), false);
  });
});

test('a stop with reason error shows the notice at once; Leave in it goes to the start screen', { skip }, async () => {
  await run(async () => {
    const p = await phone('stop-error', { native: FAKE_LAN });
    await lanGame(p);
    await stopped(p, 'error');
    await p.locator('#notice').waitFor({ state: 'visible' });
    assert.equal(await p.evaluate(() => document.activeElement.id), 'noticeAgain', 'the focus is on the first button of the notice');
    assert.deepEqual(await starts(p), [3000], 'nothing starts by itself');
    await p.click('#noticeLeave');
    await p.locator('#dlgYes').click();
    await p.locator('#start').waitFor({ state: 'visible' });
    assert.equal(await p.evaluate(() => document.activeElement.id), 'quickGo', 'the focus is on the first button of the start screen');
  });
});

test('the join form in the app has a Cancel that leads back to the start screen', { skip }, async () => {
  await run(async () => {
    const p = await phone('cancel', { native: FAKE_LAN });
    await open(p);
    await p.click('#device');
    const cancel = frame(p).locator('#cancelEdit');
    await cancel.waitFor({ state: 'visible' });
    await cancel.click();
    await p.locator('#dlgYes').click();
    await p.locator('#device').waitFor({ state: 'visible' });
  });
});

test('network: a phone that joins a game hosted by a phone has no link to its settings, and no Cancel of its own', { skip }, async () => {
  const { startDevServer } = await import(pathToFileURL(path.join(ROOT, 'mobile', 'dev', 'run.mjs')).href);
  const dev = await startDevServer({ port: 0, shellPort: 0 });
  try {
    await run(async () => {
      const shell = await devShell(dev);
      await shell.click('#lan');
      const joinUrl = (await frame(shell).locator('#consoleJoinUrl').filter({ hasText: '/play' }).textContent()).trim();
      const anna = await netPhone('Anna');
      await anna.goto(joinUrl);
      await anna.waitForSelector('#joinScreen:not(.hidden)');
      assert.equal(await anna.locator('#joinScreen a.about-link[href="/admin"]').isVisible(), false, 'the settings are on the host phone only');
      assert.equal(await anna.locator('#joinScreen a.about-link[href^="/about"]').isVisible(), true, 'About stays');
    });
  } finally {
    await dev.close();
  }
});

test('network: the dashboard on another device shows the game only while the switch is on, and never the console', { skip }, async () => {
  const { startDevServer } = await import(pathToFileURL(path.join(ROOT, 'mobile', 'dev', 'run.mjs')).href);
  const dev = await startDevServer({ port: 0, shellPort: 0 });
  try {
    await run(async () => {
      const shell = await devShell(dev);
      await shell.click('#lan');
      const f = frame(shell);
      const joinUrl = (await f.locator('#consoleJoinUrl').filter({ hasText: '/play' }).textContent()).trim();
      const dashUrl = joinUrl.replace('/play', '/dash');
      const tv = await netPhone('TV');
      await tv.goto(dashUrl);
      await tv.locator('#dashOff').waitFor({ state: 'visible' });
      assert.equal(await tv.locator('#lobby').isVisible(), false, 'off: no game');
      // The switch below the join code; the one in the tab System follows, and both show the link without a QR code.
      await f.locator('.ci-join + .dash-set .set-dash').click();
      await f.locator('.ci-join + .dash-set .app-dash-url a').filter({ hasText: dashUrl }).waitFor();
      assert.equal(await f.locator('#setDash').isChecked(), true);
      if (process.env.SHOTS) await shell.screenshot({ path: `${process.env.SHOTS}/dash-switch.png` });
      await tv.locator('#lobby').waitFor({ state: 'visible' });
      assert.equal(await tv.locator('#dashOff').isVisible(), false);
      assert.equal(await tv.locator('#adminBtn').isVisible(), false, 'no way to the game master');
      assert.equal((await tv.request.get(joinUrl.replace('/play', '/admin'))).status(), 404);
      if (process.env.SHOTS) await tv.screenshot({ path: `${process.env.SHOTS}/dash-tv.png` });
      await f.locator('.ci-join + .dash-set .set-dash').click();
      await tv.locator('#dashOff').waitFor({ state: 'visible' });
      if (process.env.SHOTS) await tv.screenshot({ path: `${process.env.SHOTS}/dash-off.png` });
    });
  } finally {
    await dev.close();
  }
});

test('network: two phones join over the lan address, direct attack, block, undo and a winner; the dashboard in the shell', { skip }, async () => {
  const { startDevServer } = await import(pathToFileURL(path.join(ROOT, 'mobile', 'dev', 'run.mjs')).href);
  const dev = await startDevServer({ port: 0, shellPort: 0 });
  try {
    await run(async () => {
      const shell = await devShell(dev);
      await shell.click('#lan');
      const url = await frame(shell).locator('#consoleJoinUrl').filter({ hasText: '/play' }).textContent();
      const joinUrl = url.trim();
      assert.equal(joinUrl, dev.joinUrl(), 'the console shows the address of the lan');
      assert.match(joinUrl, /^http:\/\/[\d.]+:\d+\/play$/);

      const anna = await netPhone('Anna');
      const ben = await netPhone('Ben');
      await netJoin(anna, joinUrl, 'Anna');
      await netJoin(ben, joinUrl, 'Ben');
      await netStart(shell);
      await anna.waitForSelector('#gameScreen:not(.hidden)');
      await ben.waitForSelector('#gameScreen:not(.hidden)');
      assert.equal(await anna.textContent('#gLife'), '40');

      // Anna attacks Ben: 7 damage, 3 of it commander damage; Ben lets 5 life and 2 commander damage through.
      await anna.click('#atkBtn');
      await anna.click('#atkSheet [data-atk-to]:has-text("Ben")');
      for (let i = 0; i < 6; i++) await anna.click('#atkSheet [data-atk="dmg"][data-d="1"]');
      for (let i = 0; i < 3; i++) await anna.click('#atkSheet [data-atk="cmd"][data-d="1"]');
      await anna.click('#atkSheet [data-atk-act="send"]');
      await ben.waitForSelector('#blkBox:not(.hidden)');
      // Block everything, then let 3 of the damage and 2 of the commander damage through.
      await ben.click('#blkBox [data-blk-act="all"]');
      for (let i = 0; i < 3; i++) await ben.click('#blkBox [data-blk="block"][data-d="-1"]');
      for (let i = 0; i < 2; i++) await ben.click('#blkBox [data-blk="blockCmd"][data-d="-1"]');
      await ben.click('#blkBox [data-blk-act="confirm"]');
      await ben.waitForSelector('#blkBox:not([open])', { state: 'attached' });
      await ben.waitForSelector('#gLife:text("35")');

      // Ben's Undo reverts the whole attack, then the life goes down to 0: Anna wins.
      await ben.click('#undoBtn');
      await ben.waitForSelector('#gLife:text("40")');
      for (let i = 0; i < 8; i++) await ben.click('.lbtn[data-d="-5"]');
      await ben.waitForFunction(() => document.querySelector('#gLife').textContent === '0');

      // The dashboard in the shell shows the winner.
      await go(shell, 'dashboard');
      const dash = frame(shell);
      await dash.locator('body').waitFor();
      await shell.waitForFunction(() => {
        const f = document.querySelector('iframe.page-view:not([inert])');
        return !!f && f.contentDocument && f.contentDocument.body.textContent.includes('Anna');
      });
      await dash.locator('#winner:not(.hidden), .win-chip').first().waitFor();
      assert.match(await dash.locator('body').textContent(), /Anna/);
    });
  } finally {
    await dev.close();
  }
});

test('network: after the shell reloads, Continue puts both phones back in the game without a reload of theirs', { skip }, async () => {
  const { startDevServer } = await import(pathToFileURL(path.join(ROOT, 'mobile', 'dev', 'run.mjs')).href);
  const dev = await startDevServer({ port: 0, shellPort: 0 });
  try {
    await run(async () => {
      const shell = await devShell(dev);
      await shell.click('#lan');
      const joinUrl = dev.joinUrl();
      const anna = await netPhone('Anna');
      const ben = await netPhone('Ben');
      await netJoin(anna, joinUrl, 'Anna');
      await netJoin(ben, joinUrl, 'Ben');
      await netStart(shell);
      await anna.waitForSelector('#gameScreen:not(.hidden)');
      await ben.waitForSelector('#gameScreen:not(.hidden)');
      await anna.click('.lbtn[data-d="-1"]');
      await anna.waitForFunction(() => document.querySelector('#gLife').textContent === '39');
      await anna.evaluate(() => { window.__mark = 'kept'; });
      await ben.evaluate(() => { window.__mark = 'kept'; });

      await shell.reload();
      await shell.locator('#continue').waitFor({ state: 'visible' });
      await shell.click('#continue');
      await frame(shell).locator('#adminView').waitFor({ state: 'visible' });

      await anna.waitForFunction(() => document.querySelector('#gLife').textContent === '39');
      await ben.waitForSelector('#gameScreen:not(.hidden)');
      assert.equal(await anna.evaluate(() => window.__mark), 'kept', 'Anna did not reload');
      assert.equal(await ben.evaluate(() => window.__mark), 'kept', 'Ben did not reload');
      assert.equal(await anna.textContent('#gLife'), '39', 'the life is kept');
    });
  } finally {
    await dev.close();
  }
});

test('network: a phone that opens /admin gets 404', { skip }, async () => {
  const { startDevServer } = await import(pathToFileURL(path.join(ROOT, 'mobile', 'dev', 'run.mjs')).href);
  const dev = await startDevServer({ port: 0, shellPort: 0 });
  try {
    await run(async () => {
      const shell = await devShell(dev);
      await shell.click('#lan');
      const phone = await netPhone('Cara');
      const res = await phone.goto(dev.joinUrl().replace(/\/play$/, '/admin'));
      assert.equal(res.status(), 404);
      // Everything loaded: the host stops with the app's page, and a file still on its way would count as an error.
      const home = await phone.goto(dev.joinUrl(), { waitUntil: 'networkidle' });
      assert.equal(home.status(), 200, 'the join page itself is served');
    });
  } finally {
    await dev.close();
  }
});

test('stop server: in the lobby of a network game it asks, Cancel stays, Yes stops the lan; not in a game on one device', { skip }, async () => {
  await run(async () => {
    const p = await phone('stop', { native: FAKE_LAN });
    await lanGame(p);
    const stops = () => p.evaluate(() => window.FortyfallNative.lan.calls.filter((c) => c[0] === 'stop').length);
    const before = await stops(); // the start of the lan stops an earlier one first
    await frame(p).locator('#stopServer').waitFor({ state: 'visible' });
    await frame(p).locator('#stopServer').click();
    await p.locator('#dlgYes').waitFor({ state: 'visible' });
    await p.click('#dlgNo');
    assert.equal(await p.locator('#start').isVisible(), false, 'Cancel stays in the game');
    assert.equal(await frame(p).locator('#stopServer').isVisible(), true);
    assert.equal(await stops(), before, 'Cancel does not stop the lan');
    await frame(p).locator('#stopServer').click();
    await p.locator('#dlgYes').click();
    await p.locator('#start').waitFor({ state: 'visible' });
    assert.equal(await stops(), before + 1, 'Yes stops the lan');
  });
  await run(async () => {
    const p = await phone('stop-local', { native: FAKE_LAN });
    await open(p);
    await playGame(p, ['Anna']);
    await go(p, 'settings');
    await frame(p).locator('#adminView').waitFor({ state: 'visible' });
    assert.equal(await frame(p).locator('#stopServer').isVisible(), false, 'no network game, no Stop server');
  });
});
