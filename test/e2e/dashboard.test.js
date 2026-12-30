// The dashboard: changes, eight players, looks, recap, the about page.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { admin, call, nextState, joinPlayers, waitFor } = require('../helpers');
const { srv, skip, run, page, phone, console_, join, tab, start, layoutBoxes } = require('./browser-kit');

test('markers: Monarch and Initiative on phone, dashboard and console', { skip }, () => run(async () => {
  const dash = await page('dashboard', { viewport: { width: 1600, height: 900 } });
  await dash.goto(srv.url + '/dash');
  const gm = await console_();
  const anna = await phone('Anna');
  const ben = await phone('Ben');
  await join(anna, 'Anna');
  await join(ben, 'Ben');
  await start(gm);
  await anna.waitForSelector('#gameScreen:not(.hidden)');
  await ben.waitForSelector('#gameScreen:not(.hidden)');
  const tileHas = (name, sym) => dash.waitForFunction(([n, s]) => {
    const tile = [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === n);
    const mk = tile && tile.querySelector('.tile-mk');
    return s === '' ? !mk : !!mk && !!mk.querySelector(`.ico-${s}`);
  }, [name, sym]);

  // Anna takes the Monarch: chip on, badge on her tile.
  await anna.click('.mk-chip[data-mk="monarch"]');
  await anna.waitForSelector('.mk-chip[data-mk="monarch"].on');
  await tileHas('Anna', 'monarch');
  assert.match(await dash.$eval('.tile-mk', (e) => e.textContent), /Monarch/, 'the marker pill carries its label');
  // Ben takes it: the badge moves.
  await ben.click('.mk-chip[data-mk="monarch"]');
  await ben.waitForSelector('.mk-chip[data-mk="monarch"].on');
  await tileHas('Ben', 'monarch');
  await tileHas('Anna', '');
  await anna.waitForSelector('.mk-chip[data-mk="monarch"]:not(.on)');
  // Tapping again gives it back to nobody.
  await ben.click('.mk-chip[data-mk="monarch"]');
  await tileHas('Ben', '');
  // The console gives the Initiative to Anna; clicking her chip again clears it.
  await tab(gm, 'players');
  const aid = await gm.$eval('#adminPlayers [data-open]', (el) => el.dataset.open);
  await gm.click(`#adminPlayers [data-open="${aid}"]`);
  await gm.click(`[data-admk="initiative|${aid}"]`);
  await anna.waitForSelector('.mk-chip[data-mk="initiative"].on');
  await tileHas('Anna', 'initiative');
  await gm.waitForSelector(`[data-admk="initiative|${aid}"].on`);
  await gm.click(`[data-admk="initiative|${aid}"]`);
  await anna.waitForSelector('.mk-chip[data-mk="initiative"]:not(.on)');
  await tileHas('Anna', '');
}));

test('changes: the dashboard shows what changed, the phone can undo', { skip }, () => run(async () => {
  const dash = await page('dashboard', { viewport: { width: 1600, height: 900 } });
  await dash.goto(srv.url + '/dash');
  const gm = await console_();
  const anna = await phone('Anna');
  const ben = await phone('Ben');
  await join(anna, 'Anna');
  await join(ben, 'Ben');
  await start(gm);
  await anna.waitForSelector('#gameScreen:not(.hidden)');
  await ben.waitForSelector('#gameScreen:not(.hidden)');
  const badge = (name) => dash.evaluate((n) => {
    const tile = [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === n);
    const b = tile && tile.querySelector('.tile-chg');
    return b ? b.textContent.trim() : null;
  }, name);
  const badgeIs = (name, text) => dash.waitForFunction(([n, x]) => {
    const tile = [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === n);
    const b = tile && tile.querySelector('.tile-chg');
    return x === null ? !b : !!b && b.textContent.trim() === x;
  }, [name, text]);

  assert.equal(await anna.isDisabled('#undoBtn'), true, 'nothing to undo yet: shown, but off');
  const boxes = () => layoutBoxes(anna, ['.lbtn[data-d="-1"]', '.lbtn[data-d="5"]', '#gMk']);
  const before = await boxes();
  for (let i = 0; i < 3; i++) await anna.click('.lbtn[data-d="-1"]');
  await badgeIs('Anna', '\u22123'); // three taps merge into one change
  // The badge never covers the life number (it sits beside it).
  const overlap = await dash.evaluate(() => {
    const tile = [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === 'Anna');
    const r = (el) => { const g = document.createRange(); g.selectNodeContents(el); return g.getBoundingClientRect(); };
    const c = tile.querySelector('.tile-chg').getBoundingClientRect();
    const l = r(tile.querySelector('.life'));
    const tb = tile.getBoundingClientRect();
    return { hit: !(c.right <= l.left || l.right <= c.left || c.bottom <= l.top || l.bottom <= c.top), inside: c.right <= tb.right && c.left >= tb.left };
  });
  assert.equal(overlap.hit, false, 'change badge does not overlap the life number');
  assert.equal(overlap.inside, true, 'change badge stays inside the tile');
  const narrow = await dash.evaluate(() => {
    const tile = [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === 'Anna');
    return { name: tile.querySelector('.tile-name').getBoundingClientRect().width, title: tile.querySelector('.tile-chg').title };
  });
  assert.ok(narrow.name > 30, 'the name keeps its width');
  assert.equal(narrow.title, '\u22123', 'the full label is the title');
  assert.equal(await badge('Ben'), null);
  await anna.waitForSelector('#undoBtn:not(.off)');
  assert.deepEqual(await boxes(), before, 'life buttons and markers do not move when the undo button appears');
  assert.equal(await ben.isDisabled('#undoBtn'), true, 'only the player who changed it can undo');
  // The badge goes away on its own after 4 s.
  await badgeIs('Anna', null);

  // Undo: life is back, the button is gone.
  await anna.click('.lbtn[data-d="-5"]');
  await badgeIs('Anna', '\u22125');
  await anna.click('#undoBtn');
  await anna.waitForSelector('#gLife:text("37")');
  await anna.waitForSelector('#undoBtn:disabled');
  assert.deepEqual(await boxes(), before, 'nor when it goes off');
  assert.ok(await anna.$eval('#undoBtn', (b) => b.disabled && Number(getComputedStyle(b).opacity) < 1), 'dimmed and not clickable');
  await badgeIs('Anna', null);

  // The console's change carries the GM mark and cannot be undone by the player.
  await tab(gm, 'players');
  const aid = await gm.$eval('#adminPlayers [data-open]', (el) => el.dataset.open);
  await gm.click(`#adminPlayers [data-open="${aid}"]`);
  await gm.click(`#adminPlayers [data-life="${aid}|-1"]`);
  await badgeIs('Anna', '\u22121 \u00b7 GM');
  assert.equal(await anna.isDisabled('#undoBtn'), true);
}));

test('dashboard with 8 players: names stay, pills fit, markers go icon-only, the GM mark shows', { skip }, () => run(async () => {
  const dash = await page('dashboard', { viewport: { width: 1280, height: 720 } });
  const players = await joinPlayers(srv, 8);
  const gm = await admin(srv);
  await call(gm, 'admin:start', {});
  await dash.goto(srv.url + '/dash');
  const startBadge = '.tile:has(.badge:not(.tile-mk):not(.turn)) ';
  await dash.waitForSelector(startBadge + '.tile-name');
  const sid = await dash.$eval(startBadge.trim(), (t) => t.dataset.id);
  await call(gm, 'admin:marker', { kind: 'monarch', id: sid });
  await call(gm, 'admin:marker', { kind: 'initiative', id: sid });
  await call(gm, 'admin:life', { id: sid, delta: -2 });
  const other = players.find((p) => p.id !== sid).id;
  await call(gm, 'admin:cmd', { id: other, fromId: sid, delta: 1, slot: 1 });
  await dash.waitForFunction(() => document.querySelectorAll('.tile-chg').length === 2 && document.querySelector('.tile-mk'));
  await dash.waitForTimeout(800); // the hit animation scales the life number for 0.6 s
  const r = await dash.evaluate((id) => {
    const rect = (el) => el.getBoundingClientRect();
    const text = (el) => { const g = document.createRange(); g.selectNodeContents(el); return rect(g); };
    const hit = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
    const out = { problems: [] };
    for (const tile of document.querySelectorAll('.tile')) {
      const tb = rect(tile);
      const inside = (el) => rect(el).left >= tb.left && rect(el).right <= tb.right && rect(el).bottom <= tb.bottom;
      const nm = tile.querySelector('.tile-name');
      if (rect(nm).width < 30) out.problems.push('name too narrow');
      for (const el of tile.querySelectorAll('.tile-head .badge, .tile-chg')) if (!inside(el)) out.problems.push('outside: ' + el.textContent.trim());
      const c = tile.querySelector('.tile-chg');
      if (c && hit(rect(c), text(tile.querySelector('.life')))) out.problems.push('badge on the life number');
      if (c && !/\u00b7 GM/.test(c.textContent)) out.problems.push('GM mark missing: ' + c.textContent);
      const g = c && c.querySelector('.chg-gm');
      if (g && (rect(g).right > rect(c).right || rect(g).bottom > rect(c).bottom)) out.problems.push('GM mark clipped: ' + c.textContent);
    }
    const tile = document.querySelector(`.tile[data-id="${id}"]`);
    out.mk = [...tile.querySelectorAll('.tile-mk')].map((m) => ({ label: m.getAttribute('aria-label'), shown: rect(m.querySelector('.mk-l')).width > 2 }));
    return out;
  }, sid);
  assert.deepEqual(r.problems, []);
  assert.equal(r.mk.length, 2, 'both markers on the starting player');
  assert.ok(r.mk.every((m) => m.label && !m.shown), 'icon-only in a narrow tile, the label stays accessible');

  // An eliminated player: the band sits at the bottom, life number and change badge stay free.
  const out = players.find((p) => p.id !== sid && p.id !== other).id;
  await call(gm, 'admin:life', { id: out, delta: -60 });
  await dash.waitForSelector(`.tile[data-id="${out}"] .dead-label`);
  const band = await dash.evaluate((id) => {
    const tile = document.querySelector(`.tile[data-id="${id}"]`);
    const rect = (el) => el.getBoundingClientRect();
    const text = (el) => { const g = document.createRange(); g.selectNodeContents(el); return rect(g); };
    const hit = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
    const band = rect(tile.querySelector('.dead-label'));
    const chip = tile.querySelector('.tile-chg');
    return {
      atBottom: Math.abs(band.bottom - rect(tile).bottom) < 2,
      hitsLife: hit(band, text(tile.querySelector('.life'))),
      hitsChip: !!chip && hit(band, rect(chip)),
      text: tile.querySelector('.dead-label').textContent.trim(),
    };
  }, out);
  assert.deepEqual(band, { atBottom: true, hitsLife: false, hitsChip: false, text: 'Eliminated' });
}));

test('dashboard on /: the console opens in a new tab, the dashboard stays', { skip }, () => run(async () => {
  const p = await page('main-desktop', { viewport: { width: 1300, height: 900 } });
  await p.goto(srv.url + '/');
  for (let i = 0; i < 2; i++) {
    const [tab] = await Promise.all([p.context().waitForEvent('page'), p.click('#adminBtn')]);
    await tab.waitForSelector('#pinInput, #adminActions', { state: 'visible' });
    assert.equal(new URL(tab.url()).pathname, '/admin');
    await tab.close();
  }
  assert.equal(new URL(p.url()).pathname, '/');
  assert.equal(await p.isVisible('#adminModal'), false, 'no console over the dashboard');
}));

test('look: the console switches the theme on every device, the next visit starts with it', { skip }, () => run(async () => {
  const theme = (p) => p.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor, document.querySelector('meta[name=theme-color]').content].join(' '));
  const gm = await console_();
  const dash = await page('dash', { viewport: { width: 1300, height: 800 } });
  await dash.goto(srv.url + '/dash');
  const p = await phone('Anna');
  await p.goto(srv.url + '/play');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  assert.equal(await theme(dash), 'woodcut rgb(13, 16, 25) #0d1019');
  const red = () => p.evaluate(() => getComputedStyle(document.querySelector('.swatch[data-color="red"]')).backgroundColor);
  assert.equal(await red(), 'rgb(185, 45, 34)');
  await tab(gm, 'system');
  await gm.selectOption('#setTheme', 'collective');
  for (const x of [gm, dash, p]) {
    await x.waitForSelector('html[data-theme="collective"]');
    assert.equal(await theme(x), 'collective rgb(6, 9, 8) #060908');
  }
  await p.waitForFunction(() => getComputedStyle(document.querySelector('.swatch[data-color="red"]')).backgroundColor === 'rgb(196, 68, 61)');
  // Set from the saved value, so it is there without a connection to the server too.
  await p.goto(srv.url + '/about');
  assert.equal(await theme(p), 'collective rgb(6, 9, 8) #060908');
  // A device that was never here before, and one that remembers another look, start with the look of the server, not with
  // the default. Without scripts of its own the page shows what it has before the first message.
  for (const old of [null, 'fantasy']) {
    const fresh = await page(`fresh-${old}`);
    await fresh.route('**/play.js*', (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
    if (old) await fresh.addInitScript((id) => { localStorage.setItem('vl-theme', id); }, old);
    await fresh.goto(srv.url + '/play');
    assert.equal(await theme(fresh), 'collective rgb(6, 9, 8) #060908', `saved: ${old}`);
  }
  await gm.selectOption('#setTheme', 'fantasy');
  await dash.waitForSelector('html[data-theme="fantasy"]');
  assert.equal(await theme(dash), 'fantasy rgb(5, 6, 10) #05060a');
  await gm.selectOption('#setTheme', 'woodcut');
  await dash.waitForSelector('html[data-theme="woodcut"]');
}));

test('about page: components and licenses, reachable from phone and console', { skip }, () => run(async () => {
  const p = await phone('phone');
  await p.goto(srv.url + '/play');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  // Next to About: the game master console, in a new tab.
  const consoleLink = '#joinScreen .about-link[href="/admin"]';
  assert.equal(await p.getAttribute(consoleLink, 'target'), '_blank');
  assert.equal(await p.textContent(consoleLink), 'Console');
  await p.click('#joinScreen .about-link[href^="/about"]');
  await p.waitForSelector('.about-table');
  const text = await p.textContent('#groups');
  for (const name of ['express', 'socket.io', 'qrcode', '@fontsource/cinzel', 'tailwindcss', 'Electrobun', 'Bun']) {
    assert.ok(text.includes(name), name);
  }
  assert.match(await p.textContent('#appLine'), /GPL-3\.0/);
  await p.click('#backLink');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  const evil = await page('evil');
  await evil.goto(srv.url + '/about?from=//evil.example');
  assert.equal(await evil.getAttribute('#backLink', 'href'), '/play', 'no redirect to other sites');
  const gm = await console_();
  await tab(gm, 'system');
  await gm.click('.adm-foot .about-link');
  await gm.waitForSelector('.about-table');
  await gm.click('#backLink');
  await gm.waitForSelector('#adminView:not(.hidden)');
}));

test('update: a page from another version reloads once with fresh files', { skip }, () => run(async () => {
  const p = await phone('phone');
  await p.goto(srv.url + '/play');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  const version = require('../../server/config').FILES_VERSION;
  assert.equal(await p.evaluate(() => localStorage.getItem('vl-version')), version, 'first visit: no reload');
  let loads = 0;
  p.on('load', () => { loads += 1; });
  await p.evaluate(() => localStorage.setItem('vl-version', '0.0.1')); // files from an older version
  await p.reload();
  await p.waitForFunction(() => sessionStorage.getItem('vl-reloaded'));
  await p.waitForSelector('#joinScreen:not(.hidden)');
  await p.waitForTimeout(500);
  assert.equal(loads, 2, 'one extra reload');
  assert.equal(await p.evaluate(() => localStorage.getItem('vl-version')), version);
}));

test('recap: the dashboard shows the course of the game under the winner', { skip }, () => run(async () => {
  const gm = await admin(srv);
  await call(gm, 'admin:resetAll');
  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:settings', { parts: { attack: true } });
  const [a, b, c, d] = await joinPlayers(srv, 4);
  await call(gm, 'admin:start');
  const dash = await page('dash-recap');
  await dash.goto(srv.url + '/dash');
  await dash.waitForSelector('.tile');
  const attack = async (from, to, dmg, cmd) => {
    await call(from.socket, 'player:attack', { to: to.id, dmg, cmd, slot: 1 });
    const st = await nextState(gm, (s) => s.attacks.length === 1);
    await call(to.socket, 'player:block', { id: st.attacks[0].id, block: 0, blockCmd: 0 });
  };
  await attack(a, b, 12, 0);
  await attack(a, c, 21, 21);
  await call(d.socket, 'player:concede', { on: true });
  assert.equal(await dash.isVisible('#winRecap'), false);
  await attack(b, a, 40, 0);
  await dash.waitForSelector('#winRecap .rec-plot');
  assert.equal(await dash.locator('#winRecap .rec-line').count(), 4);
  assert.equal(await dash.locator('#winRecap .rec-ranks li').count(), 4);
  assert.match(await dash.textContent('#winRecap .rec-hit'), /−40/);
  if (process.env.SHOTS) await dash.screenshot({ path: `${process.env.SHOTS}/recap-dash.png` });
  for (const [width, height] of [[1920, 1080], [1024, 600], [600, 1000]]) {
    await dash.setViewportSize({ width, height });
    if (process.env.SHOTS) await dash.screenshot({ path: `${process.env.SHOTS}/recap-${width}.png` });
    // The winner comes in with an animation, larger at first: waits until it is over; names what sticks out.
    const outside = () => [...document.querySelectorAll('.win-label, .win-chip, .rec-card, .rec-plot, .rec-mark, .rec-t, .rec-ranks li')]
      .map((e) => [e.className, e.getBoundingClientRect().toJSON()])
      .filter(([, r]) => !(r.top >= -1 && r.left >= -1 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1));
    let out;
    await waitFor(async () => !(out = await dash.evaluate(outside)).length)
      .catch(() => assert.fail(`not on the screen at ${width}×${height}: ${JSON.stringify(out)}`));
  }
  // Animations off: the dashboard gets the class that stops the winner's entrance and the other loops, and back on again.
  await call(gm, 'admin:settings', { parts: { attack: true }, animations: false });
  await dash.waitForFunction(() => document.body.classList.contains('no-anim'));
  await call(gm, 'admin:settings', { parts: { attack: true }, animations: true });
  await dash.waitForFunction(() => !document.body.classList.contains('no-anim'));
  await call(gm, 'admin:restart');
  await dash.waitForSelector('#winner', { state: 'hidden' });
}));
