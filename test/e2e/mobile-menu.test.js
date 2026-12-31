// The phone app: its menu, the native controls, the back button and links.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  app, skip, run, phone, frame, at, menuButton, openMenu, go, open, FAKE_LAN, IN_GAME, loaded, playGame, lanGame, held,
} = require('./mobile-kit');

const entries = (p) => p.locator('#menu .sheet-item').evaluateAll((l) => l.map((b) => [b.dataset.id, b.textContent]));

const focused = (p) => p.evaluate(() => document.activeElement.dataset.id);

// The focus is back on the button of the page that is shown: its menu button, or the centre button of the table.
const focusBack = (p) => p.waitForFunction(() => {
  const d = document.querySelector('iframe.page-view:not([inert])').contentDocument;
  const a = d.activeElement;
  return document.activeElement === d.defaultView.frameElement && d.hasFocus()
    && (a.hasAttribute('data-app-menu') || a.classList.contains('radial-centre'));
});

// The native controls as a fake: fail makes every call reject.
const FAKE_UI = `${FAKE_LAN}
window.__ui = { calls: [], fail: false };
window.FortyfallNative.ui = Object.fromEntries(['haptic', 'share'].map((name) => [name, async (o) => {
  const u = window.__ui;
  u.calls.push([name, JSON.parse(JSON.stringify(o))]);
  if (u.fail) throw Object.assign(new Error('no'), { code: 'UNAVAILABLE' });
  return { share: { shared: true } }[name];
}]));`;

test('menu: the entries on this device and hosting, in the language of the game, the current one marked', { skip }, async () => {
  await run(async () => {
    const p = await phone('menu', { native: FAKE_LAN });
    await open(p);
    await p.click('#device');
    await openMenu(p);
    assert.deepEqual(await entries(p), [['table', '✓Table'], ['settings', 'Settings'], ['leave', 'To the start screen'], ['', 'Cancel']]);
    assert.equal(await p.locator('#menu [aria-current="page"]').getAttribute('data-id'), 'table');
    await p.click('#menu [data-id="table"]');
    await p.locator('#menu').waitFor({ state: 'hidden' });
    await at(p, '/play');
    await go(p, 'settings');
    await frame(p).locator('#adminView').waitFor({ state: 'visible' });
    await frame(p).locator('#tab-system').click();
    await frame(p).locator('#setLanguage').selectOption('de');
    await p.waitForFunction(() => window.I18N.lang === 'de');
    await openMenu(p);
    assert.deepEqual(await entries(p), [['table', 'Tisch'], ['settings', '✓Einstellungen'], ['leave', 'Zum Startbildschirm'], ['', 'Abbrechen']]);
    await p.click('#menu [data-id=""]');
    await at(p, '/admin');
    await go(p, 'leave');
    await p.click('#dlgYes');
    await p.click('#lan');
    await at(p, '/admin');
    await openMenu(p);
    assert.deepEqual((await entries(p)).map((x) => x[0]), ['players', 'dashboard', 'settings', 'leave', '']);
  });
});

test('menu: while a game runs, the first entry leads back to the game', { skip }, async () => {
  await run(async () => {
    const p = await phone('menu-in-game', { native: FAKE_LAN });
    await open(p);
    await playGame(p, ['Anna', 'Ben']);
    await go(p, 'settings');
    await at(p, '/admin');
    await openMenu(p);
    assert.equal((await entries(p))[0][1], 'Back to the game');
    await p.click('#menu [data-id="table"]');
    await at(p, '/play');
  });
});

test('pages: a short fade at a change, none with Animations off', { skip }, async () => {
  await run(async () => {
    const p = await phone('fade', { native: FAKE_LAN });
    await p.emulateMedia({ reducedMotion: 'no-preference' }); // the tests run with 'reduce' otherwise
    await open(p);
    await playGame(p, ['Anna', 'Ben']);
    const fade = () => p.evaluate(() => getComputedStyle(document.querySelector('iframe.page-view:not([inert])')).animationName);
    await go(p, 'settings');
    await at(p, '/admin');
    await p.waitForFunction(() => !document.querySelector('.opening'));
    assert.equal(await fade(), 'page-in');
    await frame(p).locator('#tab-system').click();
    await frame(p).locator('#setAnim').setChecked(false, { force: true });
    await p.waitForFunction(() => document.body.classList.contains('no-anim'));
    assert.equal(await fade(), 'none');
  });
});

test('menu: every entry is as large and looks as the others, Leave too, and all fit on the screen', { skip }, async () => {
  await run(async () => {
    for (const [width, height] of [[390, 844], [844, 390], [360, 640], [820, 1180], [320, 568], [667, 375]]) {
      const p = await phone(`menu ${width}`, { viewport: { width, height }, native: FAKE_LAN, locale: 'de-DE' });
      await open(p);
      await p.click('#lan');
      await openMenu(p);
      await p.waitForFunction(() => document.querySelector('#menu').getAnimations().length === 0);
      const looks = await p.locator('#menu .sheet-item:not([aria-current])').evaluateAll((l) => l.map((b) => {
        const s = getComputedStyle(b);
        const r = b.getBoundingClientRect();
        return { look: [r.width, r.height, s.color, s.backgroundColor, s.fontSize, s.fontWeight, s.opacity].join(' '), h: r.height, on: r.top >= 0 && r.bottom <= innerHeight, cut: b.scrollWidth > b.clientWidth };
      }));
      assert.equal(looks.length, 4);
      assert.equal(new Set(looks.map((x) => x.look)).size, 1, JSON.stringify(looks));
      for (const x of looks) assert.ok(x.h >= 56 && x.on && !x.cut, `${width}x${height} ${JSON.stringify(x)}`);
      await p.close();
    }
  });
});

test('menu by keyboard: arrows and Enter, Escape closes, the focus is back on the button of the page', { skip }, async () => {
  await run(async () => {
    const p = await phone('menu-keys');
    await open(p);
    await playGame(p, ['Anna', 'Ben']);
    await (await menuButton(p)).focus();
    await p.keyboard.press('Enter');
    await p.locator('#menu').waitFor({ state: 'visible' });
    assert.equal(await focused(p), 'table', 'the current view first');
    const seen = [];
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'Home', 'End']) { await p.keyboard.press(key); seen.push(await focused(p)); }
    assert.deepEqual(seen, ['settings', 'leave', '', 'table', '', 'table', '']);
    await p.keyboard.press('Escape');
    await p.locator('#menu').waitFor({ state: 'hidden' });
    await focusBack(p);
    // Leave and its question by keyboard too: Cancel gives the focus back.
    // From the centre button: Enter opens the circle, ArrowDown reaches its menu item, Enter the app's menu.
    await p.keyboard.press('Enter');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Enter');
    await p.keyboard.press('End');
    await p.keyboard.press('ArrowUp');
    await p.keyboard.press('Enter');
    await p.locator('#dlgNo').waitFor({ state: 'visible' });
    await p.keyboard.press('Escape');
    await p.locator('#dlgNo').waitFor({ state: 'hidden' });
    await focusBack(p);
    await p.keyboard.press('Enter');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Enter');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Enter');
    await at(p, '/admin');
  });
});

test('menu by a swipe from the bottom: it opens once and changes no life; a tap beside it closes it', { skip }, async () => {
  await run(async () => {
    const p = await phone('menu-swipe');
    await open(p);
    await playGame(p, ['Anna', 'Ben']);
    await menuButton(p);
    const lives = () => frame(p).locator('#table .g-life').allInnerTexts();
    const before = await lives();
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 195, y }] : [] });
    await touch('touchStart', 820);
    for (const y of [800, 780, 760, 740]) await touch('touchMove', y);
    await touch('touchEnd');
    await p.locator('#menu').waitFor({ state: 'visible' });
    await p.waitForTimeout(500);
    assert.equal(await p.locator('#menu').isVisible(), true, 'the end of the swipe does not close it');
    await p.touchscreen.tap(195, 100);
    await p.locator('#menu').waitFor({ state: 'hidden' });
    await focusBack(p);
    assert.deepEqual(await lives(), before);
  });
});

test('the table stays alive behind Settings: its open sheet is still there, its seats stay connected', { skip }, async () => {
  await run(async () => {
    const p = await phone('alive', { native: FAKE_LAN });
    await open(p);
    await playGame(p, ['Anna', 'Ben']);
    await frame(p).locator('.seat [data-act="cmd"]').first().click();
    await frame(p).locator('.seat-sheet').first().waitFor({ state: 'visible' });
    await frame(p).locator('body').evaluate((b) => { b.ownerDocument.defaultView.__mark = 'kept'; });
    await go(p, 'settings');
    await frame(p).locator('#adminView').waitFor({ state: 'visible' });
    const hidden = p.locator('iframe.page-view[inert]');
    assert.equal(await hidden.count(), 1);
    assert.deepEqual(await hidden.evaluate((f) => [f.getAttribute('aria-hidden'), getComputedStyle(f).visibility]), ['true', 'hidden']);
    await p.waitForTimeout(300);
    const connected = () => p.evaluate(() => new Promise((resolve) => {
      const tr = window.FortyfallHost.connect();
      tr.onmessage = (text) => {
        const m = JSON.parse(text);
        if (m[1] !== 'state') return;
        tr.close();
        resolve(m[2].players.map((x) => x.connected));
      };
    }));
    assert.deepEqual(await connected(), [true, true]);
    // Its vibration is not felt while it is hidden, that of the page shown is.
    const buzz = (sel) => p.evaluate((q) => {
      const got = []; const old = window.FortyfallUi.haptic; window.FortyfallUi.haptic = (k) => got.push(k);
      document.querySelector(q).contentWindow.VL.buzz([80, 60, 80]);
      window.FortyfallUi.haptic = old;
      return got;
    }, sel);
    assert.deepEqual(await buzz('iframe.page-view[inert]'), []);
    assert.deepEqual(await buzz('iframe.page-view:not([inert])'), ['alert']);
    assert.equal(await p.evaluate(() => window.__back()), true);
    await frame(p).locator('.seat-sheet').first().waitFor({ state: 'visible' });
    assert.equal(await frame(p).locator('body').evaluate((b) => b.ownerDocument.defaultView.__mark), 'kept', 'the same page');
    await p.waitForFunction(() => document.querySelectorAll('iframe').length === 1); // Settings is gone after the fade
    await go(p, 'settings');
    await go(p, 'table');
    await frame(p).locator('.seat-sheet').first().waitFor({ state: 'visible' });
  });
});

test('native controls: haptics and share get what they need; when they reject, the web versions come', { skip }, async () => {
  await run(async () => {
    const p = await phone('native-ui', { native: FAKE_UI });
    const ui = (values) => p.evaluate((v) => { Object.assign(window.__ui, { calls: [] }, v); }, values);
    const calls = () => p.evaluate(() => window.__ui.calls);
    await open(p);
    await p.click('#device');
    await ui({});
    const shell = (fn, arg) => frame(p).locator('body').evaluate(fn, arg);
    const share = () => shell((b) => b.ownerDocument.defaultView.VL.shell().share({ url: 'http://192.168.1.5:3000/play', title: 'Fortyfall', rect: { x: 1, y: 2, width: 3, height: 4 } }));
    assert.equal(await share(), 'shared');
    await shell((b) => b.ownerDocument.defaultView.VL.buzz());
    assert.deepEqual(await calls(), [
      ['share', { url: 'http://192.168.1.5:3000/play', title: 'Fortyfall', anchor: { x: 1, y: 2, width: 3, height: 4 } }], ['haptic', { kind: 'tap' }],
    ]);

    await ui({ fail: true });
    await p.evaluate(() => { window.__felt = []; navigator.vibrate = (x) => window.__felt.push(x); });
    await shell((b) => b.ownerDocument.defaultView.VL.buzz());
    await p.waitForFunction(() => window.__felt.length);
    assert.deepEqual(await p.evaluate(() => window.__felt), [12]);
    const web = (o) => p.evaluate((v) => {
      Object.defineProperty(navigator, 'share', { configurable: true, value: v.share === undefined ? undefined : async () => { if (v.share) throw Object.assign(new Error('x'), { name: v.share }); } });
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: v.clip ? { writeText: async () => {} } : undefined });
    }, o);
    for (const [o, answer] of [[{ share: '' }, 'shared'], [{ share: 'AbortError', clip: true }, 'cancelled'], [{ share: 'NotAllowedError', clip: true }, 'copied'], [{ clip: true }, 'copied'], [{}, 'failed']]) {
      await web(o);
      assert.equal(await share(), answer, JSON.stringify(o));
    }
    await go(p, 'leave');
    await p.click('#dlgYes');
    await p.locator('#start').waitFor({ state: 'visible' });
  });
});

test('haptics in the browser: nothing before the first tap of the player', { skip }, async () => {
  await run(async () => {
    // At the load event, before the test itself touches the page: its own calls count as a gesture.
    const p = await phone('no-gesture', { init: `
      window.felt = [];
      navigator.vibrate = (x) => window.felt.push(x);
      const alert = () => new Promise((done) => { FortyfallShell.haptic('alert'); setTimeout(() => done(window.felt.length)); });
      addEventListener('load', () => { alert().then((n) => { window.before = n; }); });` });
    await open(p);
    assert.equal(await p.evaluate(() => window.before), 0);
    await p.locator('#start h1').tap();
    await p.evaluate(() => window.FortyfallShell.haptic('alert'));
    assert.deepEqual(await p.evaluate(() => window.felt), [[80, 60, 80]]);
  });
});

test('the back button: closes a dialog, goes back to the first view, asks before a game is left, and leaves the start screen to the system', { skip }, async () => {
  await run(async () => {
    const p = await phone('back', { native: FAKE_LAN });
    await open(p);
    assert.equal(await p.evaluate(() => window.__back()), false, 'on the start screen the system closes the app');
    await playGame(p, ['Anna']);
    await go(p, 'settings');
    await loaded(p, '/admin'); // so that the game seen below is the page after it
    assert.equal(await p.evaluate(() => window.__back()), true);
    await at(p, '/play');
    assert.equal(await p.evaluate(() => window.__back()), true, 'the first view asks about leaving');
    await p.locator('#dlgYes').waitFor({ state: 'visible' });
    assert.equal(await p.evaluate(() => window.__back()), true, 'a second back cancels the question');
    await p.locator('#dlgYes').waitFor({ state: 'detached' }); // hidden comes some ms before the question has ended
    assert.equal(await p.locator('#game').isVisible(), true, 'the game is still shown');
    // a dialog of the page itself is closed first, as Escape does
    await loaded(p, '/play');
    await frame(p).locator(IN_GAME).first().waitFor({ state: 'visible' });
    await p.evaluate(() => { window.__ans = null; document.querySelector('iframe.page-view:not([inert])').contentWindow.vlConfirm('Sure?', { ok: 'Yes' }).then((v) => { window.__ans = v; }); });
    assert.equal(await p.evaluate(() => window.__back()), true);
    await p.waitForFunction(() => window.__ans === false);
    assert.equal(await frame(p).locator('.vl-dialog').count(), 0, 'the page dialog is gone');
    assert.equal(await p.locator('#dlgYes').isVisible(), false, 'the game is not asked about leaving');
  });
});

test('the back button: a page whose styles are not there yet does not swallow it', { skip }, async () => {
  await run(async () => {
    const p = await phone('unstyled', { native: FAKE_LAN });
    await open(p);
    await playGame(p, ['Anna']);
    let release;
    const held = new Promise((r) => { release = r; });
    await p.route((url) => /\/css\/.*\.css$/.test(url.pathname), async (route) => { await held; await route.continue(); });
    await go(p, 'settings');
    await p.waitForFunction(() => { const d = document.querySelector('iframe.page-view:not([inert])').contentDocument; return d.querySelector('#claimModal') && d.readyState !== 'complete'; });
    assert.equal(await p.evaluate(() => window.__back()), true);
    await at(p, '/play'); // the first view
    release();
  });
});

test('the back button: a page that finishes loading after the switch to the next one does not count as the current view', { skip }, async () => {
  await run(async () => {
    const p = await phone('late', { native: FAKE_LAN });
    await lanGame(p);
    // The dashboard is slow, and the load event of the console comes in the meantime.
    await p.route((url) => url.pathname === '/dash', async (route) => { await new Promise((r) => setTimeout(r, 700)); await route.continue(); });
    await go(p, 'dashboard');
    await p.evaluate(() => document.querySelector('iframe.page-view:not([inert])').dispatchEvent(new Event('load')));
    await openMenu(p);
    assert.equal(await p.locator('#menu [aria-current]').getAttribute('data-id'), 'dashboard');
    await p.keyboard.press('Escape');
    await at(p, '/dash');
  });
});

test('links of the app stay in the shell: the console and the about page open in a frame, the way back goes to the waiting screen, other sites are left alone', { skip }, async () => {
  await run(async () => {
    const p = await phone('links', { native: FAKE_LAN });
    await open(p);
    await p.click('#device');
    // No footer in the app: the menu has the settings, with About.
    await frame(p).locator('#nameInput').fill('Anna');
    assert.equal(await frame(p).locator('.app-foot:visible').count(), 0, 'no footer on the join form');
    await frame(p).locator('#joinBtn').click();
    await frame(p).locator('#waitScreen:visible').waitFor();
    assert.equal(await frame(p).locator('.app-foot:visible').count(), 0, 'no footer after joining');
    assert.match(await frame(p).locator('#closedScreen').textContent(), /Settings → Players/);
    const windows = p.context().pages().length;
    // The menu shows the console in the frame, and no window opens.
    await go(p, 'settings');
    await at(p, '/admin');
    await loaded(p, '/admin');
    assert.equal(await p.locator('iframe.page-view:not([inert])').getAttribute('src'), '/admin', 'the console is shown in the frame');
    assert.equal(await p.locator('#game').isVisible(), true, 'the game screen is still shown');
    assert.equal(p.context().pages().length, windows, 'no new window');
    await frame(p).locator('#tab-system').click();
    await frame(p).locator('.adm-foot a.about-link').click();
    await p.waitForFunction(() => document.querySelector('iframe.page-view:not([inert])').getAttribute('src').startsWith('/about'));
    await loaded(p, '/about');
    assert.equal(await p.evaluate(() => window.__back()), true, 'back is used by the shell');
    await at(p, '/play');
    await loaded(p, '/play');
    await frame(p).locator('#waitScreen:visible').waitFor();
    assert.equal(await frame(p).locator('#meCard').textContent().then((t) => t.includes('Anna')), true, 'the player is still joined');
    // Another site: the shell does not take it; the frame's address is left as it is.
    await loaded(p, '/play');
    await frame(p).locator('#waitScreen:visible').waitFor();
    await p.evaluate(() => {
      const doc = document.querySelector('iframe.page-view:not([inert])').contentDocument;
      const a = doc.createElement('a');
      a.href = 'http://127.0.0.1:1/elsewhere';
      a.target = '_blank';
      doc.body.appendChild(a);
      a.click();
    });
    await p.waitForTimeout(300);
    await at(p, '/play'); // the shell did not change the frame for another site
  });
});

test('a seat page opened by the table: its link, the menu and the back button lead back to the table', { skip }, async () => {
  await run(async () => {
    const p = await phone('seat-page', { native: FAKE_LAN });
    await open(p);
    await p.click('#device');
    await frame(p).locator('#nameInput').fill('Anna');
    await frame(p).locator('#joinBtn').click();
    await frame(p).locator('.seat-add:visible').click();
    const ways = [
      () => frame(p).locator('#seatBar a').click(),
      () => go(p, 'table'),
      async () => assert.equal(await p.evaluate(() => window.__back()), true),
    ];
    for (const [i, way] of ways.entries()) {
      if (i) await frame(p).locator('[data-act="join"]').first().click();
      await frame(p).locator('#seatBar').waitFor({ state: 'visible' });
      await p.waitForFunction(() => /^\?seat=/.test(document.querySelector('iframe.page-view:not([inert])').contentWindow.location.search));
      await way();
      await frame(p).locator('#table .seat').first().waitFor({ state: 'visible' });
      await at(p, '/play');
      assert.equal(await p.locator('#dialog').isVisible(), false, 'no question about leaving');
    }
  });
});

test('the back button closes the open sheets of a page before it asks about leaving', { skip }, async () => {
  await run(async () => {
    const p = await phone('back-sheets', { native: FAKE_LAN });
    await open(p);
    await playGame(p, ['Anna']);
    const back = () => p.evaluate(() => window.__back());
    await frame(p).locator('#diceBtn').click();
    await frame(p).locator('#diceSheet').waitFor({ state: 'visible' });
    assert.equal(await back(), true);
    await frame(p).locator('#diceSheet').waitFor({ state: 'hidden' });
    assert.equal(await p.locator('#dialog').isVisible(), false, 'dice sheet: no question');
    await go(p, 'settings');
    await frame(p).locator('#adminView').waitFor({ state: 'visible' });
    await p.waitForFunction(() => document.querySelector('iframe.page-view:not([inert])').contentDocument.readyState === 'complete'); // before that, back leaves the page
    await p.evaluate(() => document.querySelector('iframe.page-view:not([inert])').contentDocument.getElementById('claimModal').showModal());
    assert.equal(await back(), true);
    await frame(p).locator('#claimModal').waitFor({ state: 'hidden' });
    await at(p, '/admin'); // the console is still shown
    await frame(p).locator('#tab-rules').click();
    const infoBtn = frame(p).locator('.info-btn:visible').first();
    await infoBtn.click();
    const infoPanel = frame(p).locator(`#${await infoBtn.getAttribute('aria-controls')}`);
    await infoPanel.waitFor({ state: 'visible' });
    assert.equal(await back(), true);
    await infoPanel.waitFor({ state: 'hidden' });
    await at(p, '/admin'); // explanation: the console is still shown
  });
  await run(async () => {
    const p = await phone('back-table', { native: FAKE_LAN, viewport: { width: 844, height: 390 } });
    await open(p);
    await playGame(p, ['Anna', 'Ben']);
    await frame(p).locator('.seat [data-act="cmd"]').first().click();
    await frame(p).locator('.seat-sheet').first().waitFor({ state: 'visible' });
    assert.equal(await p.evaluate(() => window.__back()), true);
    await frame(p).locator('.seat-sheet').first().waitFor({ state: 'hidden' });
    assert.equal(await p.locator('#dialog').isVisible(), false, 'sheet of a seat: no question');
  });
});

test('back pressed again while a game is being left does nothing', { skip }, async () => {
  await run(async () => {
    const p = await phone('back-leaving', { native: FAKE_LAN });
    await lanGame(p);
    await p.evaluate(() => { // the save takes until the test lets it go
      const st = window.FortyfallNative.storage; const write = st.write;
      st.write = (text) => new Promise((resolve) => { window.__saved = () => { st.write = write; resolve(write(text)); }; });
    });
    await frame(p).locator('#tab-rules').click();
    await frame(p).locator('#setLife').fill('33');
    await frame(p).locator('#setLife').blur();
    await go(p, 'players'); // the first view: back asks about leaving there
    await go(p, 'leave');
    await p.locator('#dlgYes').click();
    await p.waitForFunction(() => !!window.__saved);
    assert.equal(await p.evaluate(() => window.__back()), true);
    assert.equal(await p.locator('#dialog').isVisible(), false, 'no second question');
    await p.evaluate(() => window.__saved());
    await p.locator('#start').waitFor({ state: 'visible' });
    assert.equal(await p.locator('#dialog').isVisible(), false);
  });
});
