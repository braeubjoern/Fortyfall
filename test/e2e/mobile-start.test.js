// The phone app: start screen, Quickplay, leaving and continuing a game.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  app, skip, ROOT, run, phone, frame, at, go, openCircle, open, FAKE_LAN, IN_GAME, playGame, lifeOf, lifePlus, leave,
  starts, lanGame,
} = require('./mobile-kit');

const VERSION = require('../../server/config').SHOWN_VERSION;

test('on this device: two players join through the page, the console starts the game, a life change shows and survives switching', { skip }, async () => {
  await run(async () => {
    const p = await phone('device');
    await open(p);
    await playGame(p, ['Anna', 'Ben']);
    const before = await lifeOf(p);
    await lifePlus(p);
    for (let i = 0; i < 50 && (await lifeOf(p)) !== before + 1; i++) await p.waitForTimeout(100);
    assert.equal(await lifeOf(p), before + 1, 'the life change shows on the table');
    await go(p, 'settings');
    await go(p, 'table');
    assert.equal(await lifeOf(p), before + 1, 'the life is kept when switching Table and Console');
  });
});

test('quickplay: players and mode from the start screen, random names, the game runs at once', { skip }, async () => {
  await run(async () => {
    const p = await phone('quick');
    await open(p);
    const counts = () => p.locator('#quickCount .btn').allInnerTexts();
    assert.equal(await p.locator('#quickCount').isVisible(), true, 'the players are in view, no folding');
    assert.equal(await p.locator('#quickGo').innerText(), 'Start with 4 players');
    assert.deepEqual(await counts(), ['2', '3', '4'], 'a phone has room for four');
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/quick-phone.png` });
    await p.selectOption('#quickMode', 'brawl');
    assert.deepEqual(await counts(), ['2'], 'Brawl for two');
    await p.selectOption('#quickMode', 'brawlmulti');
    assert.deepEqual(await counts(), ['3', '4']);
    await p.click('#quickCount .btn:text-is("3")');
    assert.equal(await p.locator('#quickGo').innerText(), 'Start with 3 players');
    assert.equal(await p.inputValue('#quickMode'), 'brawlmulti');
    await p.click('#quickGo');
    const f = frame(p);
    await f.locator('#table .seat .g-life').nth(2).waitFor({ state: 'visible' });
    assert.deepEqual((await f.locator('#table .g-life').allInnerTexts()).map((x) => x.trim()), ['30', '30', '30']);
    const names = await f.locator('body').evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('vl-token')).length);
    assert.equal(names, 3, 'every seat has its own login');
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/quick-table.png` });
    await lifePlus(p);
    await f.locator('#table .g-life:text-is("31")').first().waitFor();

    // Leaving keeps it; another quick game asks before it replaces the saved one.
    await go(p, 'leave');
    await p.click('#dlgYes');
    await p.locator('#continueBox').waitFor({ state: 'visible' });
    await p.click('#quickGo');
    await p.click('#dlgNo');
    assert.equal(await p.locator('#start').isVisible(), true);
    await p.selectOption('#quickMode', 'brawl');
    await p.click('#quickGo');
    await p.click('#dlgYes');
    await frame(p).locator('#table .g-life').nth(1).waitFor({ state: 'visible' });
    assert.equal(await frame(p).locator('#table .g-life').count(), 2);

    // A mode that starts at 0 is in the list, and keeps its own switches.
    await go(p, 'leave');
    await p.click('#dlgYes');
    await p.locator('#continueBox').waitFor({ state: 'visible' });
    await p.selectOption('#quickMode', 'lorcana');
    await p.click('#quickGo');
    await p.click('#dlgYes');
    await frame(p).locator('#table .g-life').nth(1).waitFor({ state: 'visible' });
    assert.match(await frame(p).locator('#table .seat').first().innerText(), /Goal 20/);
    assert.equal(await frame(p).locator('#table .s-atk:visible').count(), 0, 'no attack button');
  });
});

test('quickplay: offered with a saved game that no longer fits, after the question; animations stay off when they were switched off', { skip }, async () => {
  await run(async () => {
    const p = await phone('quick stale', { native: FAKE_LAN });
    await open(p);
    await p.click('#quickGo');
    await frame(p).locator('#table .g-life').first().waitFor({ state: 'visible' });
    await go(p, 'leave');
    await p.click('#dlgYes');
    await p.locator('#continueBox').waitFor({ state: 'visible' });
    // An update in between, and the animations were off.
    await p.addInitScript(() => {
      if (window.top !== window || sessionStorage.getItem('aged')) return;
      sessionStorage.setItem('aged', '1');
      const s = JSON.parse(localStorage.getItem('ff-session'));
      s.state.schema = 0;
      s.state.settings.animations = false;
      localStorage.setItem('ff-session', JSON.stringify(s));
    });
    await p.reload();
    await p.waitForFunction(() => !document.querySelector('#device').disabled);
    assert.equal(await p.locator('#continueBox').isVisible(), false, 'the old game cannot be continued');
    assert.equal(await p.locator('#prefTabRules').isDisabled(), true, 'no ruleset before the answer');
    assert.equal(await p.locator('#quickGo').isVisible(), true);
    await p.click('#quickGo');
    await p.click('#dlgNo');
    assert.equal(await p.locator('#start').isVisible(), true);
    // Chosen while the host still waits for the answer.
    await p.click('#prefTabSystem');
    await p.locator('#prefAnim').uncheck();
    await p.selectOption('#prefTheme', 'fantasy');
    await p.click('#tabPlay');
    await p.click('#quickCount .btn:text-is("2")');
    await p.click('#quickGo');
    await p.click('#dlgYes');
    await frame(p).locator('#table .g-life').nth(1).waitFor({ state: 'visible' });
    await go(p, 'settings');
    await frame(p).locator('#adminView').waitFor({ state: 'visible' });
    await frame(p).locator('#tab-system').click();
    assert.equal(await frame(p).locator('#setAnim').isChecked(), false);
    assert.equal(await frame(p).locator('#setTheme').inputValue(), 'fantasy');
  });
});

test('reset everything: a stale game is replaced at once, the message goes, Ruleset and History open, and after a reload it stays gone', { skip }, async () => {
  await run(async () => {
    const p = await phone('reset stale', { native: FAKE_LAN });
    await open(p);
    await p.click('#quickGo');
    await frame(p).locator('#table .g-life').first().waitFor({ state: 'visible' });
    await go(p, 'leave');
    await p.click('#dlgYes');
    await p.locator('#continueBox').waitFor({ state: 'visible' });
    // An update in between: the saved game no longer fits this version.
    await p.addInitScript(() => {
      if (window.top !== window || sessionStorage.getItem('aged')) return;
      sessionStorage.setItem('aged', '1');
      const s = JSON.parse(localStorage.getItem('ff-session'));
      s.state.schema = 0;
      localStorage.setItem('ff-session', JSON.stringify(s));
    });
    await p.reload();
    await p.waitForFunction(() => !document.querySelector('#device').disabled);
    assert.match(await p.locator('#startMsg').textContent(), /older version/);
    assert.equal(await p.locator('#prefTabRules').isDisabled(), true, 'no ruleset while the question is open');
    assert.equal(await p.locator('#prefTabHistory').isDisabled(), true, 'no history while the question is open');
    // Chosen while the host still waits for the answer about the old game.
    await p.click('#prefTabSystem');
    await p.locator('#prefPlayerThemes').uncheck();
    await p.selectOption('#prefLifeLayout', 'value');
    await p.locator('#prefDash').check();
    await p.click('#prefReset');
    assert.equal(await p.locator('#dialog').isVisible(), true, 'asked first');
    await p.locator('#dlgYes').click();
    await p.waitForFunction(() => document.querySelector('#startMsg').hidden && document.querySelector('#prefReset').disabled && !document.querySelector('#prefTabRules').disabled && !document.querySelector('#prefTabHistory').disabled);
    assert.equal(await p.locator('#startMsg').textContent(), '', 'the message is gone at once, without a restart');
    // The other tabs are usable at once.
    await p.click('#prefTabRules');
    await p.frameLocator('#prefRules iframe').locator('#setLife').waitFor();
    await p.click('#prefTabHistory');
    await p.frameLocator('#prefHistory iframe').locator('#tabHistory').waitFor({ state: 'visible' });
    await p.click('#tabPlay');
    assert.equal(await p.locator('#startMsg').isHidden(), true);
    assert.equal(await p.locator('#continueBox').isVisible(), false, 'no saved game after the reset');
    // Really replaced in the storage before the reset ended, with the settings chosen above.
    assert.deepEqual(await p.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('ff-session'));
      return [s.state.schema !== 0, s.state.players.length, s.state.settings.playerThemes, s.state.settings.lifeLayout];
    }), [true, 0, false, 'value']);
    await p.reload();
    await p.waitForFunction(() => !document.querySelector('#device').disabled);
    assert.equal(await p.locator('#startMsg').isHidden(), true, 'the message is still gone after a reload');
    assert.equal(await p.locator('#continueBox').isVisible(), false, 'still no saved game after a reload');
    await p.click('#prefTabSystem');
    assert.deepEqual([await p.isChecked('#prefPlayerThemes'), await p.inputValue('#prefLifeLayout'), await p.isChecked('#prefDash')], [false, 'value', true], 'kept after a reload');
  });
});

test('reset everything: a failed write keeps the stale game in the storage and another message', { skip }, async () => {
  await run(async () => {
    const p = await phone('reset stale fails', { native: FAKE_LAN });
    await open(p);
    await p.click('#quickGo');
    await frame(p).locator('#table .g-life').first().waitFor({ state: 'visible' });
    await go(p, 'leave');
    await p.click('#dlgYes');
    await p.locator('#continueBox').waitFor({ state: 'visible' });
    await p.addInitScript(() => {
      if (window.top !== window || sessionStorage.getItem('aged')) return;
      sessionStorage.setItem('aged', '1');
      const s = JSON.parse(localStorage.getItem('ff-session'));
      s.state.schema = 0;
      localStorage.setItem('ff-session', JSON.stringify(s));
    });
    await p.reload();
    await p.waitForFunction(() => !document.querySelector('#device').disabled);
    // Another message on the start screen: opening a game for others fails in the network.
    await p.evaluate(() => { window.FortyfallNative.lan.network = true; });
    await p.click('#lan');
    await p.locator('#dlgYes').click(); // the question about the stale game first
    await p.waitForFunction(() => /No local network/.test(document.querySelector('#startMsg').textContent));
    // From now on writing fails: the reset cannot replace the old save.
    await p.evaluate(() => { window.FortyfallNative.storage.write = async () => { throw new Error('disk full'); }; });
    await p.click('#prefTabSystem');
    await p.click('#prefReset');
    await p.locator('#dlgYes').click();
    await p.waitForFunction(() => !document.querySelector('#prefTabRules').disabled); // the attempt ran (the host is up now)
    assert.match(await p.locator('#startMsg').textContent(), /No local network/, 'the other message is not wiped by the failed reset');
    assert.equal(await p.isDisabled('#prefReset'), false, 'the stale game is still there to reset');
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('ff-session')).state.schema), 0, 'the old save is still in the storage');
  });
});

test('quickplay: up to eight on a tablet, Two-Headed Giant only in pairs and with teams', { skip }, async () => {
  await run(async () => {
    const p = await phone('quick tablet', { viewport: { width: 1024, height: 768 } });
    await open(p);
    const counts = () => p.locator('#quickCount .btn').allInnerTexts();
    assert.deepEqual(await counts(), ['2', '3', '4', '5', '6', '7', '8']);
    await p.click('#quickCount .btn:text-is("7")');
    await p.selectOption('#quickMode', 'thg');
    assert.deepEqual(await counts(), ['4', '6', '8']);
    assert.equal(await p.locator('#quickCount [aria-pressed="true"]').innerText(), '4', 'seven is no even number');
    await p.click('#quickCount .btn:text-is("8")');
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/quick-tablet.png` });
    await p.click('#quickGo');
    await frame(p).locator('#table .g-life').nth(7).waitFor({ state: 'visible' });
    await go(p, 'settings');
    await frame(p).locator('#tab-players').click();
    await frame(p).locator('#adminPlayers .ap-words').nth(7).waitFor();
    const teams = await frame(p).locator('#adminPlayers .ap-words').allInnerTexts();
    assert.deepEqual(teams.map((x) => x.match(/Team (\d)/)?.[1]), ['1', '1', '2', '2', '3', '3', '4', '4']);
  });
});

test('leave: Cancel stays in the game; Leave, then Continue, gives the same life; a reload keeps the logins', { skip }, async () => {
  await run(async () => {
    const p = await phone('leave');
    await open(p);
    await playGame(p, ['Anna']);
    await lifePlus(p);
    const life = await lifeOf(p);
    await go(p, 'leave');
    await p.locator('#dlgNo').click();
    assert.equal(await p.locator('#game').isVisible(), true, 'Cancel stays in the game');
    await go(p, 'leave');
    await p.locator('#dlgYes').click();
    await p.locator('#start').waitFor({ state: 'visible' });
    await p.locator('#continue').waitFor({ state: 'visible' });
    await p.click('#continue');
    await frame(p).locator(IN_GAME).first().waitFor({ state: 'visible' });
    assert.equal(await lifeOf(p), life, 'same life after Leave and Continue');
    await p.reload();
    await p.locator('#continue').waitFor({ state: 'visible' });
    await p.click('#continue');
    await frame(p).locator(IN_GAME).first().waitFor({ state: 'visible' });
    assert.equal(await lifeOf(p), life, 'same life after a reload');
  });
});

test('new game over a saved one: Cancel keeps it, confirm gives an empty lobby and no old login', { skip }, async () => {
  await run(async () => {
    const p = await phone('new');
    await open(p);
    await playGame(p, ['Anna']);
    await go(p, 'leave');
    await p.locator('#dlgYes').click();
    await p.locator('#continue').waitFor({ state: 'visible' });
    await p.click('#device');
    assert.equal(await p.locator('#dialog').isVisible(), true, 'the question comes first');
    await p.locator('#dlgNo').click();
    await p.locator('#continue').waitFor({ state: 'visible' });
    await p.click('#continue');
    await frame(p).locator(IN_GAME).first().waitFor({ state: 'visible' });
    await go(p, 'leave');
    await p.locator('#dlgYes').click();
    await p.locator('#continue').waitFor({ state: 'visible' });
    await p.click('#device');
    await p.locator('#dlgYes').click();
    await frame(p).locator('#joinScreen').waitFor({ state: 'visible' });
    assert.equal(await frame(p).locator('#gameScreen').isVisible(), false, 'no old login');
    const tokens = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('vl-token') || k === 'vl-seats' || k === 'vl-seat-rot'));
    assert.deepEqual(tokens, [], 'the seats and sign-in tokens of the old game are gone');
  });
});

test('after an app update the shell is not reloaded and the game goes on', { skip }, async () => {
  await run(async () => {
    const p = await phone('update', {
      init: `if (!sessionStorage.getItem('seeded')) { localStorage.setItem('vl-version', '0.0.1'); sessionStorage.setItem('seeded', '1'); }`,
    });
    await open(p);
    await p.evaluate(() => { window.__mark = 'kept'; });
    await playGame(p, ['Anna']);
    await frame(p).locator(IN_GAME).first().waitFor({ state: 'visible' });
    assert.equal(await p.evaluate(() => window.__mark), 'kept', 'the shell did not reload');
    assert.equal(await p.evaluate(() => localStorage.getItem('vl-version')), VERSION);
  });
});

test('the start screen has its texts in English and German', { skip }, async () => {
  await run(async () => {
    const p = await phone('de');
    await open(p);
    const texts = () => p.evaluate(() => ['#quickGo', '#device', '#join', '#lan', '#tabPlay', '#prefTabRules', '#prefTabSystem'].map((s) => document.querySelector(s).textContent.trim()));
    assert.deepEqual(await texts(), ['Start with 4 players', 'Choose names and avatars first', 'Join', 'Open', 'Play', 'Ruleset', 'System']);
    await p.evaluate(() => window.I18N.setLang('de'));
    assert.deepEqual(await texts(), ['Zu 4 losspielen', 'Erst Namen und Avatare wählen', 'Beitreten', 'Eröffnen', 'Spielen', 'Regelwerk', 'System']);
    await p.evaluate(() => window.I18N.setLang('en'));
  });
});

test('a new game takes the language of the phone; a saved game and a new game after it keep the chosen one', { skip }, async () => {
  await run(async () => {
    const de = await phone('lang-de', { locale: 'de-DE' });
    await open(de);
    await playGame(de, ['Anna']);
    assert.equal(await de.evaluate(() => window.I18N.lang), 'de', 'the game starts in German');
    await go(de, 'settings');
    await frame(de).locator('#tab-system').click();
    await frame(de).locator('#setLanguage').selectOption('en');
    await leave(de);
    await open(de);
    assert.equal(await de.evaluate(() => window.I18N.lang), 'en', 'a phone in German does not change a saved game');
    await de.click('#device');
    await de.locator('#dlgYes').click();
    await frame(de).locator('#nameInput').waitFor({ state: 'visible' });
    assert.equal(await de.evaluate(() => window.I18N.lang), 'en', 'a new game keeps the last language');
    const fr = await phone('lang-fr', { locale: 'fr-FR' });
    await open(fr);
    await playGame(fr, ['Anna']);
    assert.equal(await fr.evaluate(() => window.I18N.lang), 'en', 'a language without texts gives English');
  });
});

test('the shell: without the native part hosting and joining are disabled and say so, playing here works', { skip }, async () => {
  await run(async () => {
    const p = await phone('no-lan');
    await open(p);
    for (const id of ['lan', 'join']) {
      assert.equal(await p.locator(`#${id}`).isDisabled(), true, id);
      assert.match(await p.locator(`#${id}Line`).innerText(), /Not available in this version/);
    }
    for (const id of ['quickGo', 'device']) assert.equal(await p.locator(`#${id}`).isEnabled(), true, id);
    assert.equal(await p.locator('#joinAgain').isVisible(), false);
  });
});

test('settings and ruleset on the start screen: they apply at once and to the next game', { skip }, async () => {
  await run(async () => {
    const p = await phone('prefs', { native: FAKE_LAN });
    await open(p);
    await p.click('#prefTabSystem');
    assert.equal(await p.evaluate(() => document.activeElement.id), 'prefsTitle');
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/prefs.png` });
    await p.selectOption('#prefLang', 'de');
    await p.locator('#prefsTitle', { hasText: 'System' }).waitFor();
    await p.selectOption('#prefTheme', 'collective');
    assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'collective');
    await p.locator('#prefAnim').uncheck();
    await p.click('#prefTabRules');
    const rules = p.frameLocator('#prefRules iframe');
    await rules.locator('#setLife').waitFor();
    assert.equal(await rules.locator('#conTabs').isVisible(), false, 'only the ruleset, the tabs are those of the shell');
    assert.equal(await p.locator('#prefsTitle').textContent(), 'Regelwerk');
    assert.equal(await p.locator('#prefLang').isVisible(), false);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/rules.png` });
    await rules.locator('#setLife').fill('33');
    assert.equal(await p.evaluate(() => window.__back()), true, 'the back button leads to the start screen');
    assert.equal(await p.locator('#start').isVisible(), true);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'tabPlay');
    assert.equal(await p.locator('#continueBox').isVisible(), false, 'settings alone are no saved game');
    await p.waitForFunction(() => /collective/.test(localStorage.getItem('ff-session') || '') && /"startingLife":33/.test(localStorage.getItem('ff-session')));
    await open(p);
    await p.click('#prefTabSystem');
    assert.deepEqual([await p.inputValue('#prefLang'), await p.inputValue('#prefTheme'), await p.isChecked('#prefAnim')], ['de', 'collective', false], 'kept after a restart');
    await p.click('#tabPlay');
    await p.click('#quickGo');
    await frame(p).locator('#table .g-life').first().waitFor({ state: 'visible' });
    await go(p, 'settings');
    await frame(p).locator('#tab-system').click();
    assert.deepEqual([await frame(p).locator('#setLanguage').inputValue(), await frame(p).locator('#setTheme').inputValue(), await frame(p).locator('#setAnim').isChecked()], ['de', 'collective', false]);
  });
});

test('the start screen tabs: Players is off, History opens the console history in its frame', { skip }, async () => {
  await run(async () => {
    const p = await phone('tabs-history', { native: FAKE_LAN });
    await open(p);
    await p.click('#quickGo');
    await frame(p).locator('#table .g-life').first().waitFor({ state: 'visible' });
    await go(p, 'leave');
    await p.click('#dlgYes');
    await p.locator('#continueBox').waitFor({ state: 'visible' });
    await p.waitForFunction(() => !document.querySelector('#prefTabHistory').disabled);
    assert.equal(await p.locator('#prefTabPeople').isDisabled(), true, 'no players, so no Players');
    await p.click('#prefTabHistory');
    const history = p.frameLocator('#prefHistory iframe');
    await history.locator('#tabHistory').waitFor({ state: 'visible' });
    assert.equal(await p.getAttribute('#prefHistory iframe', 'src'), '/admin?only=history');
    assert.equal(await history.locator('#conTabs').isVisible(), false, 'only the history, the tabs are those of the shell');
    assert.equal(await p.locator('#prefsTitle').textContent(), 'History');
    assert.equal(await p.getAttribute('#prefTabHistory', 'aria-selected'), 'true');
  });
});

test('the shared table starts at once with a game mode and its defaults, the players stay', { skip }, async () => {
  await run(async () => {
    for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 360, height: 640 }]) {
      const p = await phone(`start ${size.width}`, { native: FAKE_LAN, viewport: size });
      await open(p);
      await p.click('#device');
      const f = frame(p);
      for (const [i, name] of ['Anna', 'Ben', 'Cleo', 'Dora'].entries()) {
        if (i) {
          if (i === 1) await f.locator('.seat-add:visible').first().click();
          else { await openCircle(p); await f.locator('[data-bar="add"]').click(); } // the add button sits in the circle
        }
        await f.locator('#nameInput').fill(name);
        await f.locator('#joinBtn').click();
        if (i) await f.locator('#table .seat[data-mode="wait"]').nth(i).waitFor();
        else await f.locator('.seat-add:visible').first().waitFor();
        if (!i) continue;
        await f.locator('.bar-start').click();
        assert.equal(await f.locator('.start-mode').count(), i === 3 ? 15 : 12, `${i + 1} players: the modes with teams need four, the current one is not listed twice`);
        const box = await f.locator('#startCancel').boundingBox();
        assert.ok(box.y >= 0 && box.y + box.height <= size.height, 'Cancel is in view');
        await f.locator('#startCancel').click();
        await f.locator('#startSheet').waitFor({ state: 'hidden' });
      }
      await f.locator('.bar-start').click();
      await f.locator('[data-mode-id="thg"]').click();
      await f.locator('#table .g-life').nth(3).waitFor();
      assert.deepEqual(await f.locator('#table .g-life').allTextContents(), ['30', '30', '30', '30']);
      assert.deepEqual((await f.locator('#table .s-name').allTextContents()).map((x) => x.trim()).sort(), ['Anna', 'Ben', 'Cleo', 'Dora']);
      assert.equal(await f.locator('.bar-start').isVisible(), false);
    }
  });
});

test('a mode chosen on the start screen is the one of the next game, and the table starts it without a second listing', { skip }, async () => {
  await run(async () => {
    const p = await phone('chosen mode', { native: FAKE_LAN });
    await open(p);
    const name = await p.locator('#quickMode option[value="brawl"]').textContent();
    await p.selectOption('#quickMode', 'brawl');
    await p.click('#device');
    const f = frame(p);
    await f.locator('#nameInput').fill('Anna');
    await f.locator('#joinBtn').click();
    await f.locator('.seat-add:visible').first().waitFor();
    await f.locator('.seat-add:visible').first().click();
    await f.locator('#nameInput').fill('Ben');
    await f.locator('#joinBtn').click();
    await f.locator('#table .seat[data-mode="wait"]').nth(1).waitFor();
    await f.locator('.bar-start').click();
    const own = f.locator('[data-mode-id="current"]');
    await own.waitFor();
    assert.ok((await own.textContent()).includes(name), 'the settings of the host are the chosen mode');
    assert.equal(await f.locator('.start-mode[data-mode-id="brawl"]').count(), 0, 'not listed twice');
    // Rules changed after the choice are the newer ones.
    const q = await phone('chosen mode, then rules', { native: FAKE_LAN });
    await open(q);
    await q.selectOption('#quickMode', 'brawl');
    await q.click('#prefTabSystem');
    await q.click('#prefTabRules');
    await q.frameLocator('#prefRules iframe').locator('#setLife').fill('33');
    await q.click('#tabPlay');
    await q.waitForFunction(() => /"startingLife":33/.test(localStorage.getItem('ff-session') || ''));
    await q.click('#device');
    await frame(q).locator('#nameInput').fill('Anna');
    await frame(q).locator('#joinBtn').click();
    await q.waitForFunction(() => /"name":"Anna"/.test(localStorage.getItem('ff-session') || '')); // saved after the mode would have been sent
    assert.ok(await q.evaluate(() => /"startingLife":33/.test(localStorage.getItem('ff-session'))), 'the choice does not undo them');
  });
});

test('settings: Vibration turns the app\'s buzzes off; Reset everything clears the saved game and keeps the settings', { skip }, async () => {
  await run(async () => {
    const p = await phone('reset', { native: FAKE_LAN });
    await open(p);
    await p.click('#prefTabSystem');
    assert.equal(await p.isDisabled('#prefReset'), true, 'no saved game, nothing to reset');
    await p.click('#tabPlay');
    await p.evaluate(() => { window.__buzzes = 0; navigator.vibrate = () => { window.__buzzes += 1; return true; }; });
    const buzz = () => p.evaluate(() => { window.FortyfallShell.haptic('press'); return window.__buzzes; });
    assert.equal(await buzz(), 1, 'vibrates by default');
    await p.click('#prefTabSystem');
    await p.locator('#prefVibrate').uncheck();
    assert.equal(await buzz(), 1, 'switched off: no vibration');
    assert.equal(await p.evaluate(() => localStorage.getItem('vl-vibrate')), '0', 'kept for this device');
    await p.locator('#prefVibrate').check();
    assert.equal(await buzz(), 2);
    await p.locator('#prefAnim').uncheck();
    await p.click('#tabPlay');

    await playGame(p, ['Anna']);
    await go(p, 'leave');
    await p.locator('#dlgYes').click();
    await p.locator('#continue').waitFor({ state: 'visible' });
    await p.click('#prefTabSystem');
    assert.equal(await p.isDisabled('#prefReset'), false, 'a saved game can be reset');
    await p.click('#prefReset');
    assert.equal(await p.locator('#dialog').isVisible(), true, 'asked first');
    await p.locator('#dlgNo').click();
    await p.click('#tabPlay');
    await p.locator('#continue').waitFor({ state: 'visible' });
    await p.click('#prefTabSystem');
    await p.click('#prefReset');
    await p.locator('#dlgYes').click();
    await p.waitForFunction(() => document.querySelector('#prefReset').disabled);
    await p.click('#tabPlay');
    await p.locator('#continueBox').waitFor({ state: 'hidden' });
    await p.click('#prefTabSystem');
    assert.deepEqual([await p.isChecked('#prefAnim'), await p.isChecked('#prefVibrate')], [false, true], 'the settings stay');
  });
});

test('settings on the start screen: Players choose their own look, Life buttons and Activate dashboard are seen in the console of the game and kept after a reload', { skip }, async () => {
  await run(async () => {
    const p = await phone('prefs system', { native: FAKE_LAN });
    await open(p);
    await p.click('#prefTabSystem');
    assert.deepEqual([await p.isChecked('#prefPlayerThemes'), await p.inputValue('#prefLifeLayout'), await p.isChecked('#prefDash')], [true, 'sign', false], 'the values of the console');
    await p.locator('#prefPlayerThemes').uncheck();
    await p.selectOption('#prefLifeLayout', 'value');
    await p.locator('#prefDash').check();
    await p.waitForFunction(() => {
      const s = localStorage.getItem('ff-session') || '';
      return /"playerThemes":false/.test(s) && /"lifeLayout":"value"/.test(s) && localStorage.getItem('vl-dash') === '1';
    });
    await p.click('#tabPlay');
    await lanGame(p);
    const f = frame(p);
    await f.locator('.ci-join + .dash-set .app-dash-url a').filter({ hasText: '/dash' }).waitFor();
    await f.locator('#tab-system').click();
    assert.deepEqual([await f.locator('#setPlayerThemes').isChecked(), await f.locator('#setLifeLayout').inputValue(), await f.locator('#setDash').isChecked()], [false, 'value', true], 'seen in the console of the game');
    await open(p);
    await p.click('#prefTabSystem');
    assert.deepEqual([await p.isChecked('#prefPlayerThemes'), await p.inputValue('#prefLifeLayout'), await p.isChecked('#prefDash')], [false, 'value', true], 'kept after a reload');
    // Without a lan this phone cannot open a game for others: no dashboard switch there.
    const noLan = await phone('prefs no lan');
    await open(noLan);
    await noLan.click('#prefTabSystem');
    assert.equal(await noLan.locator('#prefDashRow').isVisible(), false, 'no Activate dashboard without a lan');
    assert.equal(await noLan.locator('#prefPlayerThemes').isVisible(), true);
    assert.equal(await noLan.locator('#prefLifeLayout').isVisible(), true);
  });
});

test('the tabs switch and mark the current one; Ruleset is off while a question is open', { skip }, async () => {
  await run(async () => {
    const p = await phone('tabs', { native: FAKE_LAN });
    await open(p);
    const marked = () => p.evaluate(() => ['tabPlay', 'prefTabRules', 'prefTabSystem'].filter((id) => document.getElementById(id).getAttribute('aria-selected') === 'true'));
    assert.deepEqual(await marked(), ['tabPlay']);
    await p.click('#prefTabSystem');
    assert.equal(await p.locator('#prefs').isVisible(), true);
    assert.deepEqual(await marked(), ['prefTabSystem']);
    for (const b of await p.locator('#prefSystem .info-btn:visible').all()) {
      await b.click();
      const text = await p.textContent('#' + await b.getAttribute('aria-controls'));
      assert.ok(text.trim() && !/^[a-z]+\.[a-zA-Z]+$/.test(text), await b.getAttribute('data-info'));
      await b.click();
    }
    await p.click('#prefTabRules');
    await p.frameLocator('#prefRules iframe').locator('#setLife').waitFor();
    assert.deepEqual(await marked(), ['prefTabRules']);
    await p.click('#tabPlay');
    assert.equal(await p.locator('#start').isVisible(), true);
    assert.deepEqual(await marked(), ['tabPlay']);
    // A saved game: the question about it is open, and the ruleset is off meanwhile.
    await p.click('#quickGo');
    await frame(p).locator('#table .g-life').first().waitFor({ state: 'visible' });
    await go(p, 'leave');
    await p.click('#dlgYes');
    await p.locator('#continueBox').waitFor({ state: 'visible' });
    await p.click('#device');
    await p.locator('#dlgNo').waitFor({ state: 'visible' });
    assert.equal(await p.locator('#prefTabRules').isDisabled(), true, 'a question is open');
    await p.click('#dlgNo');
    await p.waitForFunction(() => !document.querySelector('#prefTabRules').disabled);
    // An open explanation does not hold a tab back. The last of two quick taps wins, one frame at most.
    await p.click('#prefTabRules');
    await p.frameLocator('#prefRules iframe').locator('#tabRules .info-btn').first().click();
    await p.click('#prefTabSystem');
    assert.deepEqual(await marked(), ['prefTabSystem']);
    // Reset everything: the tabs work again at once.
    await p.click('#prefReset');
    await p.click('#dlgYes');
    await p.waitForFunction(() => document.querySelector('#prefReset').disabled && !document.querySelector('#prefTabRules').disabled);
    await p.click('#tabPlay');
    assert.deepEqual(await marked(), ['tabPlay']);
    await p.evaluate(() => { document.querySelector('#prefTabRules').click(); document.querySelector('#prefTabSystem').click(); });
    await p.waitForTimeout(300);
    assert.deepEqual(await marked(), ['prefTabSystem']);
  });
});

test('quickplay as set: a rule changed on the start screen is used, a mode picked in the list gives its defaults', { skip }, async () => {
  await run(async () => {
    const p = await phone('quick-rules');
    await open(p);
    await p.click('#prefTabRules');
    const rules = p.frameLocator('#prefRules iframe');
    await rules.locator('#setLife').waitFor();
    await rules.locator('#setLife').fill('33');
    await rules.locator('#setLife').press('Tab');
    await p.click('#tabPlay');
    assert.equal(await p.locator('#start').isVisible(), true);
    await p.locator('#quickMode option[value="current"]').waitFor({ state: 'attached' });
    assert.equal(await p.inputValue('#quickMode'), 'current', 'the option of the ruleset is selected');
    assert.equal(await p.locator('#quickMode option').first().innerText(), 'As set in the ruleset');
    await p.click('#quickGo');
    await frame(p).locator('#table .g-life').first().waitFor({ state: 'visible' });
    assert.deepEqual((await frame(p).locator('#table .g-life').allInnerTexts()).map((x) => x.trim()), ['33', '33', '33', '33'], 'the changed life');

    // The game is started: the option is gone. A mode picked in the list has its own defaults.
    await go(p, 'leave');
    await p.click('#dlgYes');
    await p.locator('#continueBox').waitFor({ state: 'visible' });
    assert.equal(await p.locator('#quickMode option[value="current"]').count(), 0, 'no option after a game started');
    await p.selectOption('#quickMode', 'commander');
    await p.click('#quickGo');
    await p.click('#dlgYes');
    await frame(p).locator('#table .g-life').first().waitFor({ state: 'visible' });
    assert.deepEqual((await frame(p).locator('#table .g-life').allInnerTexts()).map((x) => x.trim()), ['40', '40', '40', '40'], 'the defaults of the mode');

    // A saved game (left, still running): a rule changed now is used by the next start, after the question.
    await go(p, 'leave');
    await p.click('#dlgYes');
    await p.locator('#continueBox').waitFor({ state: 'visible' });
    await p.click('#prefTabRules');
    const again = p.frameLocator('#prefRules iframe');
    await again.locator('#setLife').waitFor();
    await again.locator('#setLife').fill('33');
    await again.locator('#setLife').press('Tab');
    await p.click('#tabPlay');
    await p.locator('#quickMode option[value="current"]').waitFor({ state: 'attached' });
    assert.equal(await p.inputValue('#quickMode'), 'current', 'the ruleset is selected with a game saved');
    await p.click('#quickGo');
    await p.click('#dlgYes');
    await frame(p).locator('#table .g-life').first().waitFor({ state: 'visible' });
    assert.deepEqual((await frame(p).locator('#table .g-life').allInnerTexts()).map((x) => x.trim()), ['33', '33', '33', '33'], 'the changed life after a saved game');
  });
});

test('start screen: ruleset and history use the whole width beside the tabs', { skip }, () => run(async () => {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 850, height: 390 }]) {
    const p = await phone(`wide ${viewport.width}`, { viewport });
    await open(p);
    for (const [tab, panel] of [['#prefTabRules', '#tabRules'], ['#prefTabHistory', '#tabHistory']]) {
      await p.click(tab);
      const el = p.frameLocator(`${tab.replace('Tab', '')} iframe`).locator(panel);
      await el.waitFor({ state: 'visible' });
      assert.equal(await el.evaluate((e) => Math.round(e.getBoundingClientRect().left)), 0, `${panel} at ${viewport.width}`);
    }
  }
}));
