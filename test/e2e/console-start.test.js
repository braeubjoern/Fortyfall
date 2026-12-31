// The console: PIN, update hint, explanations, addresses.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fakeGithub, PIN, admin, call, nextState, joinPlayers } = require('../helpers');
const { srv, skip, run, page, phone, console_, join, tab, openRules, start } = require('./browser-kit');

test('update hint: at the top of the console before the login, not during a game', { skip }, async () => {
  const github = await fakeGithub(() => ({ tag_name: 'v99.0.0' }));
  try {
    await run(async () => {
      const gm = await page('console', { viewport: { width: 1300, height: 900 } });
      await gm.goto(srv.url + '/admin');
      await gm.waitForSelector('#updateHint:not(.hidden)');
      assert.match(await gm.textContent('#updateHint'), /99\.0\.0 is available/);
      assert.equal(await gm.getAttribute('#updateLink', 'href'), 'https://github.com/braeubjoern/Fortyfall/releases/tag/v99.0.0');
      await gm.fill('#pinInput', PIN);
      await gm.press('#pinInput', 'Enter');
      await gm.waitForSelector('#adminView:not(.hidden)');
      await join(await phone('p1'), 'Anna');
      await gm.click('[data-act="0"]:not([disabled])');
      await gm.waitForSelector('#updateHint', { state: 'hidden' });
      await tab(gm, 'system');
      await gm.uncheck('#setUpdate');
      await gm.waitForFunction(() => !document.querySelector('#setUpdate').checked);
    }, { env: { UPDATE_CHECK: '1', UPDATE_URL: github.url } });
  } finally {
    github.close();
  }
});

test('console: wrong PIN is refused, firewall hint opens on click only', { skip }, () => run(async () => {
  const p = await page('console', { viewport: { width: 1300, height: 900 } });
  await p.goto(srv.url + '/admin');
  await p.waitForFunction(() => document.activeElement && document.activeElement.id === 'pinInput');
  await p.fill('#pinInput', '0000');
  await p.press('#pinInput', 'Enter');
  await p.waitForFunction(() => document.querySelector('#pinError').textContent.trim() !== '');
  assert.equal(await p.isVisible('#adminView'), false);
  // A wrong PIN marks the field, and the field has the focus again.
  assert.equal(await p.getAttribute('#pinInput', 'aria-invalid'), 'true');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'pinInput');
  await p.fill('#pinInput', PIN);
  await p.press('#pinInput', 'Enter');
  await p.waitForSelector('#adminView:not(.hidden)');
  assert.equal(await p.$eval('.ci-help', (d) => d.open), false);
  await p.click('.ci-help summary');
  assert.equal(await p.$eval('.ci-help', (d) => d.open), true);
  assert.match(await p.textContent('.ci-help'), new RegExp(`ufw allow ${srv.port}/tcp`));
  // The addresses are links that open in a new tab.
  await p.waitForSelector('#dashUrl a');
  assert.match(await p.getAttribute('#dashUrl a', 'href'), /\/dash$/);
  assert.equal(await p.getAttribute('#dashUrl a', 'target'), '_blank');
  assert.match(await p.getAttribute('#consoleJoinUrl a', 'href'), /\/play$/);
  // "View log" loads the action log when opened.
  await tab(p, 'system');
  await p.click('#logView summary');
  await p.waitForFunction(() => /admin:auth/.test(document.querySelector('#logText').textContent));
  const dash = await page('dashboard');
  await dash.goto(srv.url + '/dash');
  assert.equal(await dash.isVisible('.ci-help'), false, 'no hint on the dashboard');
  await dash.waitForSelector('#joinUrl a');
  assert.equal(await dash.textContent('#appVersion'), `v${require('../../server/config').SHOWN_VERSION}`);
  assert.match(await dash.getAttribute('#joinUrl a', 'href'), /\/play$/);
}));

test('console: explanations open below their row; several stay open, the same (i) or Escape closes the last', { skip }, () => run(async () => {
  const [anna, ben] = await joinPlayers(srv, 2); // Players and Seats are disabled without players
  const gm = await console_();
  await tab(gm, 'rules');
  await openRules(gm);
  const btn = '#setDirectAttack >> xpath=../.. >> .info-btn';
  const panel = async (b) => `#${await gm.getAttribute(b, 'aria-controls')}`;
  const panelId = await panel(btn);
  assert.equal(await gm.isVisible(panelId), false);
  assert.match(await gm.getAttribute(btn, 'aria-label'), /^(Erklärung|Explanation): /, 'the name tells the topic');
  await gm.click(btn);
  assert.match(await gm.textContent(panelId), /send damage to an opponent/);
  assert.equal(await gm.getAttribute(btn, 'aria-expanded'), 'true');
  assert.equal(await gm.isChecked('#setDirectAttack'), true, 'on by default, the (i) does not switch it');
  // a second explanation opens and the first stays open
  const goal = '[data-info="set.goalInfo"]';
  await gm.click(goal);
  assert.equal(await gm.isVisible(panelId), true);
  assert.equal(await gm.isVisible(await panel(goal)), true);
  if (process.env.SHOTS) await gm.screenshot({ path: `${process.env.SHOTS}/info.png` });
  await gm.click(btn); // the same (i) again: closes that one only
  assert.equal(await gm.isVisible(panelId), false);
  assert.equal(await gm.isVisible(await panel(goal)), true);
  await gm.keyboard.press('Escape'); // closes the last one opened
  assert.equal(await gm.isVisible(await panel(goal)), false);
  // Every (i) has a text, also on a phone.
  for (const width of [375]) {
    await gm.setViewportSize({ width, height: 800 });
    let seen = 0;
    for (const name of ['game', 'players', 'seats', 'rules', 'system']) {
      await tab(gm, name);
      for (const b of await gm.locator('.info-btn:visible').all()) {
        await b.scrollIntoViewIfNeeded();
        await b.click();
        const text = await gm.textContent(`#${await b.getAttribute('aria-controls')}`);
        assert.ok(text.trim(), await b.getAttribute('data-info'));
        assert.doesNotMatch(text, /^[a-z]+\.[a-zA-Z]+$/);
        await b.click();
        seen += 1;
      }
      if (process.env.SHOTS) await gm.screenshot({ path: `${process.env.SHOTS}/console-${name}-${width}.png` });
    }
    assert.ok(seen >= 10, `the explanations of all tabs, ${seen}`);
  }
  // The attacks' explanation goes with its card once the attack is answered.
  await start(gm);
  await nextState(anna.socket, (s) => s.phase === 'running'); // the attack goes another way than the click
  assert.ok((await call(anna.socket, 'player:attack', { to: ben.id, dmg: 3, cmd: 0 })).ok);
  await gm.click('#admAttacks .info-btn');
  const attackPanel = await panel('#admAttacks > .info-btn');
  assert.equal(await gm.isVisible(attackPanel), true);
  assert.ok((await call(ben.socket, 'player:block', { id: (await nextState(ben.socket, (s) => s.attacks.length)).attacks[0].id, block: 0, blockCmd: 0 })).ok);
  await gm.waitForSelector('#admAttacks', { state: 'hidden' });
  assert.equal(await gm.isVisible(attackPanel), false);
}));

test('console: the network name has a switch; a TV server has no own address', { skip }, async () => {
  await run(async () => {
    const gm = await console_();
    const on = await admin(srv);
    await tab(gm, 'system');
    assert.equal(await gm.isChecked('#setMdnsOn'), false);
    assert.equal(await gm.isVisible('#setMdns'), false);
    assert.equal(await gm.isVisible('#setOwnUrl'), true);
    await gm.check('#setMdnsOn');
    await nextState(on, (s) => s.localName === 'fortyfall');
    await gm.waitForSelector('#setMdns', { state: 'visible' });
    assert.equal(await gm.inputValue('#setMdns'), 'fortyfall');
    // Emptied: the default name comes back, also while the field has the focus.
    await gm.fill('#setMdns', '');
    await gm.press('#setMdns', 'Enter');
    assert.equal(await gm.inputValue('#setMdns'), 'fortyfall');
    // A refused name does not stay behind: off and on again works.
    await gm.fill('#setMdns', 'my game!');
    await gm.press('#setMdns', 'Enter');
    await gm.uncheck('#setMdnsOn');
    await nextState(on, (s) => s.localName === '');
    await gm.waitForSelector('#setMdns', { state: 'hidden' });
    await gm.check('#setMdnsOn');
    await nextState(on, (s) => s.localName === 'fortyfall');
    await gm.uncheck('#setMdnsOn');
    await nextState(on, (s) => s.localName === '');
  });
  await run(async () => {
    const gm = await console_();
    await tab(gm, 'system');
    assert.equal(await gm.isVisible('#setMdnsOn'), true);
    assert.equal(await gm.isDisabled('#setMdnsOn'), true);
    assert.equal(await gm.isVisible('#setOwnUrl'), false);
    await tab(gm, 'game');
    await gm.waitForSelector('#dashUrl a');
    assert.equal(await gm.isVisible('.ci-help'), true, 'a container shows the help too, with its port');
  }, { env: { FORTYFALL_CONTAINER: '1', FORTYFALL_TV: '1' } });
});

test('console: addresses fold during a game, short player cards on a phone', { skip }, () => run(async () => {
  const gm = await console_();
  const open = () => gm.$eval('#consoleHead', (d) => d.open);
  assert.equal(await open(), true, 'open in the lobby');
  const [anna] = await joinPlayers(srv, 2);
  await start(gm);
  await gm.waitForSelector('[data-act="2"]');
  await gm.waitForFunction(() => !document.querySelector('#consoleHead').open);
  assert.equal(await gm.isVisible('#headStatus'), true, 'the folded line warns about the dashboard');
  assert.match(await gm.textContent('#headStatus'), /dashboard/i);
  assert.match(await gm.textContent('#conStatus'), /2 players/i);
  // Opened by hand it stays open when the state changes.
  await gm.click('#consoleHead > summary');
  await call(anna.socket, 'player:life', { delta: -1 });
  await gm.waitForFunction(() => document.querySelector('#gamePlayers [data-setlife]').value === '39');
  assert.equal(await open(), true);
  await tab(gm, 'players');
  assert.equal(await gm.inputValue('#adminPlayers [data-setlife] >> nth=0'), '39');
  // Colour, avatar and team only in an opened row.
  assert.equal(await gm.locator('[data-team]').count(), 0);
  await gm.setViewportSize({ width: 360, height: 740 });
  await gm.click('#adminPlayers [data-open] >> nth=0');
  assert.equal(await gm.locator('[data-team]:visible').count(), 1, 'only this player');
  assert.equal(await gm.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing sticks out');
  // Back in the lobby the addresses open again.
  await tab(gm, 'game');
  await gm.click('#consoleHead > summary');
  await gm.click('[data-act="2"]');
  await gm.click('.vl-dialog [data-answer="yes"]');
  await gm.waitForFunction(() => document.querySelector('#consoleHead').open);
}));

test('start locked without players: the reason is under the button until somebody joins', { skip }, () => run(async () => {
  const gm = await console_();
  await tab(gm, 'game');
  await gm.waitForSelector('#adminActions [data-act="0"][disabled]');
  assert.equal(await gm.textContent('#adminActions .hint'), 'No players have joined yet.');
  await join(await phone('p1'), 'Anna');
  await gm.waitForSelector('#adminActions [data-act="0"]:not([disabled])');
  assert.equal(await gm.locator('#adminActions .hint').count(), 0);
}));
