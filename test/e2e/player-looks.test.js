// Browser tests (Playwright, Chromium): every player can have an own look. It is chosen in the join form, applies to
// the player's page, tile and panel, and the tile looks the same as on a page that has this look as a whole.
// SHOTS=<folder> writes pictures.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { startServer, admin, call, joinPlayers, nextState, launch } = require('../helpers');

let chromium;
try { ({ chromium } = require('playwright')); } catch { /* not installed: the tests are skipped */ }
const skip = !chromium && 'playwright is not installed (npm install, npx playwright install chromium)';

let browser;
before(async () => { if (!skip) browser = await launch(chromium); });
after(async () => { if (browser) await browser.close(); });
const LOOKS = ['woodcut', 'fantasy', 'collective'];
const shot = (p, name) => (process.env.SHOTS ? p.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) }) : null);

async function run(fn) {
  const srv = await startServer();
  const errors = [];
  const contexts = [];
  const open = async (url, size, players = [], draw = false) => {
    const ctx = await browser.newContext({ viewport: size, reducedMotion: 'reduce', draw });
    contexts.push(ctx);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    if (players.length) {
      await p.goto(srv.url + '/about');
      await p.evaluate((tokens) => {
        if (tokens.length > 1) localStorage.setItem('vl-seats', JSON.stringify(tokens.map((_, i) => String(i + 1))));
        tokens.forEach((token, i) => localStorage.setItem(i ? `vl-token-${i + 1}` : 'vl-token', token));
      }, players.map((x) => x.token));
    }
    await p.goto(srv.url + url);
    return p;
  };
  try {
    await fn({ srv, gm: await admin(srv), open });
  } finally {
    for (const c of contexts) await c.close();
    await srv.stop();
  }
  assert.deepEqual(errors, []);
}

// How an element and everything in it is drawn, without sizes and places.
const drawn = (p, sel) => p.$eval(sel, (root) => {
  const props = ['color', 'backgroundColor', 'backgroundImage', 'fontFamily', 'fontWeight', 'textTransform', 'letterSpacing', 'wordSpacing', 'fontFeatureSettings', 'boxShadow', 'textShadow', 'borderTopColor', 'borderTopStyle', 'borderImageSource', 'borderTopLeftRadius', 'clipPath', 'filter', 'content', 'isolation', 'maskImage'];
  // The bars of two looks are not equally high, so the tiles differ by a pixel: only whether a length is there counts.
  const len = (v) => v.replace(/-?[\d.]+(?:e[+-]\d+)?px/g, (x) => (parseFloat(x) ? 'len' : '0'));
  return [root, ...root.querySelectorAll('*:not(svg *)')].flatMap((e) => [null, '::before', '::after'].map((pseudo) => {
    const cs = getComputedStyle(e, pseudo);
    return `${e.className?.baseVal ?? e.className}${pseudo || ''} `.replace(/ ?\blook\b/, '') + (pseudo && cs.content === 'none' ? '' : props.map((k) => `${k}=${len(cs[k])}`).join('; '));
  }));
});
const same = (got, want, what) => {
  assert.equal(got.length, want.length, what);
  got.forEach((x, i) => assert.equal(x, want[i], what));
};

test('own looks: a tile and a panel look as on a page with this look, whatever the page has', { skip }, () => run(async ({ srv, gm, open }) => {
  const players = await joinPlayers(srv, 4);
  // The others have a look of their own too, so their colours stay the same while the page changes.
  for (const o of players.slice(1)) await call(o.socket, 'player:update', { theme: 'fantasy' });
  await call(gm, 'admin:start');
  const dash = await open('/', { width: 1280, height: 800 });
  const table = await open('/play', { width: 820, height: 1180 }, players);
  await table.waitForFunction((n) => document.querySelectorAll('.seat .g-life').length === n, players.length);
  const mode = async (look, own) => {
    await call(gm, 'admin:settings', { theme: look });
    await call(players[0].socket, 'player:update', { theme: own });
    await nextState(gm, (st) => st.settings.theme === look);
    for (const [p, sel] of [[dash, '.tile'], [table, '.seat']]) {
      await p.waitForFunction(([sel, look, own]) => document.documentElement.dataset.theme === look
        && (document.querySelector(sel)?.dataset.theme || look) === own, [sel, look, own]);
    }
    await dash.waitForTimeout(400); // transitions
    return [await drawn(dash, '.tile'), await drawn(table, '.seat')];
  };
  for (const own of LOOKS) {
    const [tile, seat] = await mode(own, own);
    for (const look of LOOKS.filter((x) => x !== own)) {
      const [t, s] = await mode(look, own);
      same(t, tile, `tile in ${own} on ${look}`);
      same(s, seat, `panel in ${own} on ${look}`);
    }
  }
}));

test('own looks: chosen when joining, seen on the page at once, on the dashboard and until it is switched off', { skip }, () => run(async ({ gm, open }) => {
  await call(gm, 'admin:settings', { theme: 'woodcut', language: 'en' });
  const p = await open('/play', { width: 390, height: 844 });
  const look = () => p.evaluate(() => document.documentElement.dataset.theme);
  const shown = () => p.evaluate(() => document.querySelector('#lookName').textContent);
  await p.waitForSelector('#lookNext');
  // One stepper in one line: [<] name [>]. Its buttons are plain .btn of the page look:
  // no look class and no data-theme, or they would take that look.
  assert.equal(await p.$eval('#lookRow', (el) => el.getAttribute('aria-labelledby')), 'lookLabel');
  assert.equal(await p.$eval('#lookName', (el) => el.getAttribute('aria-live')), 'polite');
  assert.deepEqual(await p.$$eval('#lookRow > *', (els) => els.map((el) => el.id)), ['lookPrev', 'lookName', 'lookNext'], 'only back, name and next');
  assert.deepEqual(await p.$$eval('#lookRow .btn', (els) => els.map((b) => [b.id, b.getAttribute('aria-label'), b.className, b.dataset.theme || null,
    Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height)])),
  [['lookPrev', 'Previous look', 'btn', null, 48, 48], ['lookNext', 'Next look', 'btn', null, 48, 48]]);
  assert.equal(await shown(), 'Woodcut');
  await p.click('#lookNext');
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'fantasy');
  assert.equal(await shown(), 'Fantasy');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'lookNext', 'the focus stays');
  // A quick double tap: both taps count, even while the first cross-fade still runs.
  await p.evaluate(() => { document.querySelector('#lookNext').click(); document.querySelector('#lookNext').click(); });
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'underwater');
  assert.equal(await shown(), 'Sunken');
  // After the last comes the first, and the other way round.
  await p.click('#lookNext');
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'woodcut');
  await p.click('#lookPrev');
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'underwater');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'lookPrev', 'the focus stays');
  await p.click('#lookPrev');
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'collective');
  assert.equal(await shown(), 'Collective');
  // Arrow keys work while the focus is in the stepper, and the focus stays where it is.
  await p.keyboard.press('ArrowRight');
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'underwater');
  await p.keyboard.press('ArrowLeft');
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'collective');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'lookPrev', 'the focus stays on the arrows');
  assert.equal(await p.evaluate(() => localStorage.getItem('vl-theme')), 'woodcut', 'the look of the game stays the saved one');
  await p.locator('#lookRow').scrollIntoViewIfNeeded();
  await shot(p, 'join');
  await p.click('#joinBtn');
  await p.waitForSelector('#waitScreen:not(.hidden)');
  assert.equal((await nextState(gm, (st) => st.players.length === 1)).players[0].theme, 'collective');
  assert.equal(await look(), 'collective');

  await p.click('#editBtn');
  await p.click('#lookPrev'); // collective back to fantasy
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'fantasy');
  await p.click('#cancelEdit');
  await p.waitForSelector('#waitScreen:not(.hidden)');
  assert.equal(await look(), 'collective', 'cancelled: the look of before');

  await call(gm, 'admin:settings', { playerThemes: false });
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'woodcut');
  await p.click('#editBtn');
  assert.equal(await p.isVisible('#lookRow'), false);
}));

test('join form: nothing moves when the look changes or another known player is picked', { skip }, () => run(async ({ gm, open }) => {
  await call(gm, 'admin:settings', { theme: 'woodcut', language: 'en' });
  const p = await open('/play', { width: 820, height: 1180 });
  await p.waitForSelector('#lookNext');
  await p.fill('#nameInput', 'Anna');
  await p.click('#joinBtn');
  await p.waitForSelector('#waitScreen:not(.hidden)');

  const id = (await nextState(gm, (st) => st.players.length === 1)).players[0].id;
  await call(gm, 'admin:kick', { id });
  if (await p.isVisible('#noticeOk')) await p.click('#noticeOk');
  else await p.reload();
  await p.waitForSelector('#knownForget:not(.keep-place)', { state: 'visible' });

  const places = () => p.evaluate(() => {
    const f = document.querySelector('#joinScreen');
    const top = f.getBoundingClientRect().top;
    return ['#nameInput', '#avatarGrid', '#palette', '#lookRow', '#codeBox'].map((s) => Math.round(f.querySelector(s).getBoundingClientRect().top - top));
  });
  const want = await places();
  const settled = async () => p.evaluate(() => document.fonts.ready.then(() => {}));
  // The stepper itself: its field, buttons and lines keep their size and place at every look.
  const stepper = () => p.evaluate(() => {
    const field = document.querySelector('#lookField').getBoundingClientRect();
    // Places inside the field (y from its top): the field itself keeps its height, so the
    // buttons and what follows them keep theirs, whatever stands above the field.
    const rect = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y - field.top), Math.round(r.width), Math.round(r.height)]; };
    const name = document.querySelector('#lookName');
    return { field: [Math.round(field.x), Math.round(field.y), Math.round(field.width), Math.round(field.height)], prev: rect('#lookPrev'), next: rect('#lookNext'), row: rect('#lookRow'),
      code: Math.round(document.querySelector('#codeBox').getBoundingClientRect().top - field.top),
      nameW: [name.scrollWidth, name.clientWidth], nameH: Math.round(name.getBoundingClientRect().height),
      view: innerWidth };
  });
  const stepped = async () => p.evaluate(() => document.documentElement.dataset.theme);
  // Step through every look (and back over the wrap to the first), with the same places.
  const wantStepper = await stepper();
  for (const theme of ['fantasy', 'collective', 'underwater', 'woodcut']) {
    await p.click('#lookNext');
    await p.waitForFunction((t) => document.documentElement.dataset.theme === t, theme);
    await settled();
    assert.deepEqual(await places(), want, theme);
    const got = await stepper();
    assert.deepEqual([got.field[2], got.field[3], got.prev, got.next, got.row[3], got.code], [wantStepper.field[2], wantStepper.field[3], wantStepper.prev, wantStepper.next, wantStepper.row[3], wantStepper.code], `stepper in ${theme}`);
    assert.ok(got.nameW[0] <= got.nameW[1], `the name is not cut off in ${theme}`);
    assert.equal(got.nameH, wantStepper.nameH, `the name stays one line in ${theme}`);
  }
  assert.equal(await stepped(), 'woodcut');

  await p.click('#knownList [data-known=""]');
  await p.waitForSelector('#knownForget.keep-place', { state: 'attached' });
  assert.equal(await p.isVisible('#knownForget.keep-place'), false, 'the hidden forget button keeps its place');
  await p.click('#lookNext');
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'fantasy');
  await settled();
  assert.deepEqual(await places(), want, 'someone else');

  // At 320 px, in both languages: no name is cut off, nothing leaves the screen, and the
  // stepper (its field, buttons and what follows in its column) does not move. Places above
  // it are not compared here: the closed Quickplay folds to two lines in one look's font.
  await p.setViewportSize({ width: 320, height: 640 });
  await settled();
  const narrowStepper = await stepper();
  const fits = async (parts, what) => {
    const got = await stepper();
    assert.deepEqual([got.field[3], got.prev, got.next, got.row[3], got.code, got.nameH], [parts.field[3], parts.prev, parts.next, parts.row[3], parts.code, parts.nameH], what);
    assert.ok(got.nameW[0] <= got.nameW[1], `${what}: the name is not cut off`);
    assert.ok(got.prev[0] >= 0 && got.next[0] + got.next[2] <= got.view, `${what}: the stepper is on the screen`);
  };
  for (const theme of ['collective', 'underwater', 'woodcut', 'fantasy']) {
    await p.click('#lookNext');
    await p.waitForFunction((t) => document.documentElement.dataset.theme === t, theme);
    await settled();
    await fits(narrowStepper, `320 px ${theme}`);
  }
  await call(gm, 'admin:settings', { language: 'de' });
  await p.waitForFunction(() => document.querySelector('#lookLabel').textContent === 'Design');
  await settled();
  assert.equal(await p.$eval('#lookPrev', (b) => b.getAttribute('aria-label')), 'Vorheriges Design');
  assert.equal(await p.$eval('#lookNext', (b) => b.getAttribute('aria-label')), 'Nächstes Design');
  const deStepper = await stepper();
  assert.deepEqual([deStepper.field[3], deStepper.row[3]], [narrowStepper.field[3], narrowStepper.row[3]], 'the field is as high in German');
  for (const theme of ['collective', 'underwater', 'woodcut', 'fantasy']) {
    await p.click('#lookNext');
    await p.waitForFunction((t) => document.documentElement.dataset.theme === t, theme);
    await settled();
    await fits(deStepper, `320 px de ${theme}`);
  }
}));

test('own looks: the draw shows the avatar beside the name', { skip }, () => run(async ({ srv, gm, open }) => {
  const players = await joinPlayers(srv, 4);
  await Promise.all(['fantasy', 'collective', 'woodcut'].map((theme, i) => call(players[i].socket, 'player:update', { theme, name: ['Lantern Otter', 'Ben', 'A very long name for a player'][i] })));
  for (const [name, size] of [['tv', { width: 1920, height: 1080 }], ['phone', { width: 390, height: 844 }]]) {
    const dash = await open('/', size, [], true);
    await dash.waitForSelector(name === 'tv' ? '#lobbyList li' : '.tile', { state: 'attached' });
    await call(gm, 'admin:restart');
    await dash.waitForSelector('#draw.done');
    const box = await dash.evaluate(() => {
      const r = (sel) => document.querySelector(sel).getBoundingClientRect().toJSON();
      return { av: r('#drawName .win-av'), text: r('#drawName .draw-text'), all: r('#drawName'), w: innerWidth };
    });
    assert.ok(box.av.width > 30 && Math.abs(box.av.width - box.av.height) < 1, 'a round picture');
    assert.ok(box.av.right <= box.text.left, 'the avatar is on the left of the name');
    assert.ok(box.all.left >= 0 && box.all.right <= box.w, 'on the screen');
    assert.equal(await dash.$eval('#drawName', (e) => e.style.getPropertyValue('--c') !== ''), true);
    await shot(dash, `draw-${name}`);
    await dash.evaluate(() => document.querySelector('#draw').click());
    await shot(dash, `dash-${name}`);
  }
  const table = await open('/play', { width: 820, height: 1180 }, players);
  await table.waitForSelector('.seat:nth-child(4)[data-mode="game"]');
  await shot(table, 'table');
}));
