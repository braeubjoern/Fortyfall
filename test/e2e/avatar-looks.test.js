// Browser tests (Playwright, Chromium): every avatar on every page is drawn in the style of its own set and keeps it when
// the look changes. The files of the sets come only when needed. And the console's avatar dialog with its sets.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, admin, call, joinPlayers, nextState, PIN, AVATARS } = require('../helpers');

let chromium;
try { ({ chromium } = require('playwright')); } catch { /* not installed: the tests are skipped */ }
const skip = !chromium && 'playwright is not installed (npm install, npx playwright install chromium)';

let browser;
before(async () => { if (!skip) browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}); });
after(async () => { if (browser) await browser.close(); });

// open(path, tokens): a device with these players as its seats, or without any.
async function run(fn) {
  const srv = await startServer();
  const errors = [];
  const contexts = [];
  const open = async (path, players = []) => {
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 }, reducedMotion: 'reduce' });
    contexts.push(ctx);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/status of 404|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text()); });
    if (players.length) {
      await p.goto(srv.url + '/about');
      await p.evaluate((tokens) => {
        if (tokens.length > 1) localStorage.setItem('vl-seats', JSON.stringify(tokens.map((_, i) => String(i + 1))));
        tokens.forEach((token, i) => localStorage.setItem(i ? `vl-token-${i + 1}` : 'vl-token', token));
      }, players.map((x) => x.token));
    }
    await p.goto(srv.url + path);
    await p.evaluate(() => { window.sameLoad = true; });
    return p;
  };
  try {
    await fn({ srv, gm: await admin(srv), open });
  } finally {
    for (const c of contexts) await c.close();
    await srv.stop();
  }
  assert.deepEqual(errors, [], 'no script errors or CSP violations');
}

// Waits until `sel` finds n pictures and each of them is an avatar of one of these sets. Says what is there if not.
async function drawnFrom(p, sel, n, sets, what = '') {
  const check = ([sel, sets]) => [...document.querySelectorAll(sel)].map((e) => {
    const box = document.createElement('div');
    return VLAvatars.list.some((a) => sets.includes(a.set) && [false, true].some((hurt) => {
      const svg = VLAvatars.svg(a.id, { hurt });
      if (svg.includes('data-avatar-pic')) return false;
      box.innerHTML = svg;
      return box.innerHTML === e.outerHTML;
    }));
  });
  let seen;
  for (let i = 0; i < 60; i++) {
    seen = await p.evaluate(check, [sel, sets]);
    if (seen.length === n && seen.every(Boolean)) {
      assert.equal(await p.evaluate(() => window.sameLoad), true, `${sel}: without a reload`);
      return;
    }
    await p.waitForTimeout(50);
  }
  assert.fail(`${sel} from ${sets} ${what}: ${seen.filter(Boolean).length} of ${seen.length} pictures, expected ${n}`);
}
const loaded = (p) => p.evaluate(() => performance.getEntriesByType('resource').map((r) => /\/avatars\/([a-z]+)\.js/.exec(r.name)).filter(Boolean).map((m) => m[1]).sort());
const MIXED = [AVATARS.sets.woodcut[3], AVATARS.sets.underwater[4], AVATARS.sets.collective[5]];
const SETS = ['woodcut', 'underwater', 'collective'];
async function eachLook(gm, places) {
  for (const look of ['fantasy', 'woodcut', 'collective', 'underwater']) {
    await call(gm, 'admin:settings', { theme: look });
    for (const [p, sel, n, sets] of places) {
      await p.waitForSelector(`html[data-theme="${look}"]`);
      await drawnFrom(p, sel, n, sets || [look], look);
    }
  }
}
async function login(p) {
  await p.fill('#pinInput', PIN);
  await p.press('#pinInput', 'Enter');
  await p.waitForSelector('#adminView:not(.hidden)');
  await p.click('#tab-players');
}

test('avatar looks: players keep their avatar and its style, the join form offers the set of the look', { skip }, () => run(async ({ srv, gm, open }) => {
  const [a, b, c] = await joinPlayers(srv, 3, MIXED);
  const dash = await open('/dash');
  const form = await open('/play');
  const own = await open('/play', [a]);
  const table = await open('/play', [b, c]);
  const con = await open('/admin');
  await login(con);
  await con.click(`#adminPlayers [data-open="${a.id}"]`);
  await drawnFrom(own, '#meCard .me-av > svg', 1, ['woodcut']);
  assert.deepEqual(await loaded(own), ['woodcut'], 'a page loads only the sets it shows');
  await eachLook(gm, [
    [dash, '#lobbyList .av > svg', 3, SETS], [form, '#avatarGrid .av-pick > svg', 16], [own, '#meCard .me-av > svg', 1, ['woodcut']],
    [table, '.seat [data-f="av"] > svg', 2, SETS], [con, '#adminPlayers .av > svg', 3, SETS], [con, '#adminPlayers .ap-pic > svg', 1, SETS],
  ]);
}));

test('avatar looks: a running game, the winner and the recap keep the styles', { skip }, () => run(async ({ srv, gm, open }) => {
  const ps = await joinPlayers(srv, 3, MIXED);
  await call(gm, 'admin:start');
  await call(gm, 'admin:life', { id: ps[1].id, value: 3 }); // battered
  const dash = await open('/dash');
  const own = await open('/play', [ps[0]]);
  const table = await open('/play', ps.slice(1));
  await dash.waitForSelector('#board .av svg');
  const boards = await dash.locator('#board .av > svg').count();
  assert.ok(boards >= 3);
  await eachLook(gm, [[dash, '#board .av > svg', boards, SETS], [own, '#gName .g-av > svg', 1, SETS], [table, '.seat [data-f="av"] > svg', 2, SETS]]);
  for (const x of ps.slice(1)) await call(x.socket, 'player:concede', { on: true });
  await nextState(gm, (s) => s.players.filter((x) => x.conceded).length === 2);
  await dash.waitForSelector('#winner:not(.hidden) .win-av svg');
  await dash.waitForSelector('#winRecap .rec-av svg');
  const ranks = await dash.locator('#winRecap .rec-av > svg').count();
  await eachLook(gm, [[dash, '#winName .win-av > svg', 1, SETS], [dash, '#winRecap .rec-av > svg', ranks, SETS]]);
}));

test('avatar looks: the join form changes a suggested avatar with the look, a chosen one stays', { skip }, () => run(async ({ gm, open }) => {
  const p = await open('/play');
  const now = () => p.evaluate(() => [document.querySelector('#avatarGrid .sel').dataset.avatar, document.querySelector('#nameInput').value]);
  const look = async (theme) => { await call(gm, 'admin:settings', { theme }); await p.waitForSelector(`html[data-theme="${theme}"]`); };
  await drawnFrom(p, '#avatarGrid .av-pick > svg', 16, ['woodcut']);
  await look('underwater');
  await drawnFrom(p, '#avatarGrid .av-pick > svg', 16, ['underwater']);
  const [id, name] = await now();
  assert.equal(name, AVATARS.name(id, 'en'));
  await p.click('#avatarGrid .av-pick >> nth=6');
  const chosen = await now();
  await look('collective');
  await drawnFrom(p, '#avatarGrid .av-pick > svg', 16, ['underwater', 'collective']);
  assert.deepEqual(await now(), chosen);
  const sets = await p.$$eval('#avatarGrid .av-pick', (els) => els.map((e) => VLAvatars.list.find((a) => a.id === e.dataset.avatar).set));
  assert.deepEqual(sets, ['underwater', ...Array(15).fill('collective')]);
}));

test('avatar looks: the avatar dialog opens before its pictures and shows the set of the look, the others by choice', { skip }, () => run(async ({ srv, gm, open }) => {
  const own = AVATARS.sets.woodcut[50];
  const [a] = await joinPlayers(srv, 1, [own]);
  const con = await open('/admin');
  await login(con);
  await con.click(`#adminPlayers [data-open="${a.id}"]`);
  await drawnFrom(con, '#adminPlayers .ap-pic > svg', 1, ['woodcut']);
  // In the same task as the click: names and focus are there, of the pictures only the own one.
  const first = await con.evaluate((id) => {
    document.querySelector(`#adminPlayers [data-avatar="${id}"]`).click();
    const all = [...document.querySelectorAll('#avGrid button')];
    return { open: document.getElementById('avDialog').open, n: all.length, named: all.filter((x) => x.getAttribute('aria-label') && x.title).length,
      focus: document.activeElement.dataset.pick, pictures: all.filter((x) => x.querySelector('svg')).map((x) => x.dataset.pick) };
  }, a.id);
  assert.deepEqual(first, { open: true, n: 100, named: 100, focus: own, pictures: [own] });
  // Every button in view has the picture of its own avatar, from this set.
  const inView = (set) => con.waitForFunction((set) => {
    const box = document.getElementById('avGrid').getBoundingClientRect();
    const seen = [...document.querySelectorAll('#avGrid button')].filter((x) => { const r = x.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; });
    const t = document.createElement('div');
    return seen.length > 10 && seen.every((x) => {
      const svg = VLAvatars.svg(x.dataset.pick);
      t.innerHTML = svg;
      return VLAvatars.sets[set].includes(x.dataset.pick) && !svg.includes('data-avatar-pic') && x.querySelector('svg') && x.querySelector('svg').outerHTML === t.innerHTML;
    });
  }, set, { timeout: 5000 });
  await inView('woodcut');
  // Another look for the game changes nothing in the open dialog.
  await call(gm, 'admin:settings', { theme: 'collective' });
  await con.waitForSelector('html[data-theme="collective"]');
  assert.equal(await con.evaluate(() => document.activeElement.dataset.pick), own, 'the focus stays');
  await inView('woodcut');
  await con.selectOption('#avLook', 'underwater');
  await inView('underwater');
  assert.equal(await con.locator('#avGrid [tabindex="0"]').count(), 1, 'one Tab stop, also without the own avatar');
  await con.keyboard.press('Escape');
  await con.waitForSelector('#avDialog', { state: 'hidden' });
  await con.click(`#adminPlayers [data-avatar="${a.id}"]`);
  assert.equal(await con.inputValue('#avLook'), 'collective');
  await inView('collective');
  await con.keyboard.press('End');
  await inView('collective');
  assert.equal(await con.evaluate(() => window.sameLoad), true);
}));
