// The player page: joining, a full game, counters, turn timer, conceding.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { admin, call, nextState, joinPlayers, COLORS, AVATARS } = require('../helpers');
const { srv, skip, run, page, phone, console_, join, tab, start } = require('./browser-kit');

test('a full game: join, start, life and commander damage, dashboard, winner', { skip }, () => run(async () => {
  const dash = await page('dashboard', { viewport: { width: 1600, height: 900 } });
  await dash.goto(srv.url + '/dash');
  const gm = await console_();
  const xss = '<img src=x onerror=__xss=1>'; // fits the 28 characters of a name
  const ps = [];
  for (const n of ['Anna', xss, 'Chris']) { const p = await phone(n); await join(p, n); ps.push(p); }
  await dash.waitForFunction((n) => document.querySelector('#lobbyList').textContent.includes(n), xss);

  await start(gm);
  for (const p of ps) await p.waitForSelector('#gameScreen:not(.hidden)');
  assert.equal(await ps[0].textContent('#gLife'), '40');
  await ps[0].click('.lbtn[data-d="-5"]');
  await ps[0].click('.lbtn[data-d="-1"]');
  await ps[0].locator('.cbtn[data-d="1"]').first().click();
  await ps[0].waitForFunction(() => document.querySelector('#gLife').textContent === '33');
  await dash.waitForFunction(() => document.body.textContent.includes('33'));

  for (const p of ps.slice(1)) for (let k = 0; k < 8; k++) await p.click('.lbtn[data-d="-5"]');
  await dash.waitForFunction(() => document.body.textContent.includes('Anna') && document.querySelector('#winner:not(.hidden), .win-chip'));

  for (const p of [dash, gm, ...ps]) assert.equal(await p.evaluate(() => window.__xss), undefined, 'name is shown as text');
}));

test('quickplay in the browser: from the join page to the table without the console, gone once somebody has joined or it is off', { skip }, () => run(async () => {
  const p = await phone('quick');
  await p.goto(srv.url + '/play');
  await p.waitForSelector('#quickBox:not(.hidden)');
  assert.equal(await p.locator('#quickGo').isVisible(), false, 'closed at first');
  await p.click('#quickBox summary');
  assert.deepEqual(await p.locator('#quickCount .btn').allInnerTexts(), ['2', '3', '4'], 'a phone has room for four');
  await p.selectOption('#quickMode', 'thg');
  assert.deepEqual(await p.locator('#quickCount .btn').allInnerTexts(), ['4']);
  await p.selectOption('#quickMode', 'brawlmulti');
  await p.click('#quickCount .btn:text-is("3")');
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/quick-join.png` });

  // Another player joins and leaves: the offer goes and comes back.
  const other = await phone('other');
  await join(other, 'Anna');
  await p.waitForSelector('#quickBox.hidden', { state: 'attached' });
  await other.click('#leaveBtn');
  await other.click('.vl-dialog .btn:not(.ghost):text-is("Give up my seat")');
  await p.waitForSelector('#quickBox:not(.hidden)');

  const gm = await console_();
  await tab(gm, 'system');
  await gm.uncheck('#setQuick');
  await p.waitForSelector('#quickBox.hidden', { state: 'attached' });
  await gm.check('#setQuick');
  await p.waitForSelector('#quickBox:not(.hidden)');

  await p.click('#quickGo');
  await p.locator('#table .seat .g-life').nth(2).waitFor({ state: 'visible' });
  assert.deepEqual((await p.locator('#table .g-life').allInnerTexts()).map((x) => x.trim()), ['30', '30', '30']);
  await p.locator('#table [data-d="1"]').first().click();
  await p.locator('#table .g-life:text-is("31")').first().waitFor();
  await p.reload();
  await p.locator('#table .g-life:text-is("31")').first().waitFor();
}));

test('device switch via the claim QR code', { skip }, () => run(async () => {
  const gm = await console_();
  const old = await phone('old');
  await join(old, 'Anna');
  await join(await phone('other'), 'Ben');
  await start(gm);
  await old.waitForSelector('#gameScreen:not(.hidden)');
  await tab(gm, 'players');
  await gm.click('#adminPlayers [data-open] >> nth=0');
  await gm.click('[data-claim] >> nth=0');
  await gm.waitForSelector('#claimModal[open]');
  const url = (await gm.textContent('#claimUrl')).replace(/^http:\/\/[^/]+/, srv.url);
  const fresh = await phone('new');
  await fresh.goto(url);
  await fresh.waitForSelector('#gameScreen:not(.hidden)');
  assert.match(await fresh.textContent('#gName'), /Anna/);
  await old.waitForSelector('#noticeScreen:not(.hidden)');
}));

test('two commanders: the switch adds a second counter for opponents', { skip }, () => run(async () => {
  const gm = await console_();
  const anna = await phone('Anna');
  const ben = await phone('Ben');
  await join(anna, 'Anna');
  await join(ben, 'Ben');
  await ben.check('#waitScreen .partner-toggle');
  await start(gm);
  await anna.waitForSelector('#gameScreen:not(.hidden)');
  await anna.waitForSelector('.cmd-row.partner');
  await anna.locator('.cbtn[data-slot="2"][data-d="1"]').first().click();
  await anna.waitForFunction(() => document.querySelector('#gLife').textContent === '39');
}));

test('join form: no "Add player" before joining, the footer only on the first page, Cancel on the page of a new seat', { skip }, () => run(async () => {
  const p = await phone('form');
  await p.goto(srv.url + '/play');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  assert.equal(await p.locator('#joinScreen .seat-add').count(), 0, 'no "Add player" while the form is open');
  assert.equal(await p.locator('#joinScreen .app-foot').isVisible(), true, 'the footer is on the first page');
  assert.equal(await p.locator('#cancelEdit').isVisible(), false, 'a browser alone has nothing to cancel');
  await p.fill('#nameInput', 'Anna');
  await p.click('#joinBtn');
  await p.waitForSelector('#waitScreen:not(.hidden)');
  assert.equal(await p.locator('.app-foot:visible').count(), 0, 'no footer after joining');
  assert.equal(await p.locator('#waitScreen .seat-add').isVisible(), true, '"Add player" is there after joining');
  await p.click('#waitScreen .seat-add');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  assert.equal(await p.locator('#joinScreen .app-foot').isVisible(), false, 'no footer on the page of a seat');
  const cancel = p.locator('#cancelEdit');
  assert.equal(await cancel.isVisible(), true, 'Cancel is shown');
  const [c, j] = await p.$$eval('.join-bar .btn:not(.hidden)', (els) => els.map((b) => b.getBoundingClientRect().height));
  assert.equal(c, j, 'as large as Join');
  await cancel.click();
  await p.waitForSelector('#table .seat, .seat[data-mode="wait"]');
  assert.equal(new URL(p.url()).search, '', 'back at the table');
}));

test('phone: leaving the lobby goes back to a fresh /play', { skip }, () => run(async () => {
  const p = await phone('phone');
  await join(p, 'Anna');
  await p.click('#leaveBtn');
  await p.click('.vl-dialog [data-answer="yes"]');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  assert.equal(new URL(p.url()).pathname, '/play');
  assert.equal(await p.evaluate(() => localStorage.getItem('vl-token')), null);
  // Install as app: without the browser's prompt, the steps are shown.
  await p.click('#joinScreen .pwa-install');
  await p.waitForSelector('.vl-dialog');
  assert.match(await p.textContent('.vl-dialog-text'), /Home Screen/);
  assert.equal(await p.$$eval('.vl-dialog button', (b) => b.length), 1);
}));

test('phone in portrait: the game master button on / is visible, nothing sticks out', { skip }, () => run(async () => {
  const p = await phone('main');
  await p.goto(srv.url + '/');
  await p.waitForSelector('#adminBtn');
  const box = await p.locator('#adminBtn').boundingBox();
  // The phone's screen width (innerWidth grows with content that sticks out).
  const { width } = p.viewportSize();
  assert.ok(box && box.x >= 0 && box.x + box.width <= width, `button inside the screen (${JSON.stringify(box)}, ${width})`);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth) <= width, 'no horizontal scrolling');
}));

test('turn timer: the active player pauses it for the combat phase', { skip }, () => run(async () => {
  const gm = await admin(srv);
  await call(gm, 'admin:settings', { turnTimer: 120 });
  const a = await phone('a');
  const b = await phone('b');
  await join(a, 'Anna');
  await join(b, 'Ben');
  await call(gm, 'admin:start');
  await call(gm, 'admin:table', { action: 'autofill' });
  await call(gm, 'admin:turn', { action: 'fixOrder' });
  let st = await nextState(gm, (st) => st.turn.status === 'confirm');
  // The seating is confirmed in turn order, starting player first.
  const first = st.players.find((x) => x.id === st.turn.order[0]).name === 'Anna' ? a : b;
  const other = first === a ? b : a;
  for (const p of [first, other]) await p.click('#confirmYes');
  st = await nextState(gm, (st) => st.turn.status === 'running');
  await first.click('#combatBtn');
  await first.waitForSelector('#combatBtn.on');
  await first.waitForFunction(() => document.querySelector('.t-timer').textContent.startsWith('⏸'));
  await other.waitForSelector('.t-combat');
  assert.equal(await other.$('#combatBtn'), null, 'only the active player has the button');
  await first.click('#combatBtn');
  await first.waitForSelector('#combatBtn:not(.on)');
  await other.waitForSelector('.t-combat', { state: 'detached' });

  // The attack button starts it too. Closed without an attack, the timer goes on.
  await call(gm, 'admin:settings', { parts: { attack: true } });
  await first.click('#atkBtn');
  await other.waitForSelector('.t-combat');
  await first.click('#atkCard [data-atk-act="cancel"]');
  await other.waitForSelector('.t-combat', { state: 'detached' });
  await first.click('#atkBtn');
  await first.click('#atkCard [data-atk-act="send"]');
  await other.waitForSelector('.t-combat');
  await other.click('#blkCard .blk-confirm');
  await other.waitForSelector('.t-combat', { state: 'detached' });
}));

test('commander damage: a click that spans an update counts, and the focus stays for the next key', { skip }, () => run(async () => {
  const gm = await admin(srv);
  const p = await phone('Anna'); await join(p, 'Anna');
  const ben = await srv.connect();
  assert.ok((await call(ben, 'player:join', { name: 'Ben', color: COLORS.at(-1), avatar: AVATARS.ids.at(-1) })).ok);
  await call(gm, 'admin:start');
  await p.waitForSelector('#gameScreen:not(.hidden)');
  for (const [list, plus] of [['#gCmd', '#gCmd .cbtn[data-d="1"]'], ['#gCtr', '#gCtr .cbtn[data-k="poison"][data-d="1"]']]) {
    const shows = (n) => p.waitForFunction(([q, v]) => document.querySelector(q + ' .cmd-val').textContent === v, [list, String(n)]);
    await p.hover(plus);
    await p.mouse.down();
    await p.mouse.up();
    await p.mouse.down(); // the second click starts before the answer to the first one
    await shows(1);
    await p.mouse.up();
    await shows(2);
    await p.mouse.down();
    const life = 39 - (list === '#gCmd' ? 0 : 1);
    await call(ben, 'player:life', { delta: -1 }); // somebody else's change
    await p.waitForFunction((v) => [...document.querySelectorAll('#gOverview .ov-life')].some((e) => e.textContent === v), String(life));
    await p.mouse.up();
    await shows(3);
    await p.focus(plus);
    await p.keyboard.press('Enter');
    await shows(4);
    await p.keyboard.press('Enter');
    await shows(5);
  }
}));

test('counters: poison, commander tax and an own counter on the phone', { skip }, () => run(async () => {
  const gm = await console_();
  const a = await phone('Anna'); await join(a, 'Anna');
  const b = await phone('Ben'); await join(b, 'Ben');
  await start(gm);
  await a.waitForSelector('#gameScreen:not(.hidden)');
  for (let i = 0; i < 3; i++) await a.click('#gCtr .cbtn[data-k="poison"][data-d="1"]');
  await a.waitForSelector('#gCtr .ctr-row:first-child .cmd-val:text("3")');
  await a.click('#gCtr .cbtn[data-k="tax"][data-d="2"]');
  await a.waitForSelector('#gCtr .ctr-row:nth-child(2) .cmd-val:text("2")');
  // every -/+ says what it changes
  assert.match(await a.getAttribute('#gCtr .cbtn[data-k="poison"][data-d="-1"]', 'aria-label'), /^(Poison|Giftmarken): −1$/);
  assert.match(await a.getAttribute('#gCtr .cbtn[data-k="tax"][data-d="2"]', 'aria-label'), /^Tax: \+2$/);
  assert.match(await a.getAttribute('#gCmd .cbtn[data-d="1"]', 'aria-label'), /^(Commander-Schaden von|Commander damage from) Ben: \+1$/);
  // the starting player's star is a picture with a name
  await a.waitForSelector('#gOverview [role="img"]:has-text("★")');
  assert.match(await a.getAttribute('#gOverview [role="img"]:has-text("★")', 'aria-label'), /^(Startspieler|Starting player)$/);
  const xss = '<img src=x onerror=__xss=1>';
  await a.fill('#ctrName', xss.slice(0, 16));
  await a.click('#ctrAdd');
  await a.waitForSelector('#gCtr .ctr-row:nth-child(3)');
  assert.equal(await a.evaluate(() => window.__xss), undefined);
  assert.equal(await a.inputValue('#ctrName'), '', 'the field is emptied');
  await a.click('#gCtr .ctr-row:nth-child(3) .cbtn[data-d="1"]');
  await a.waitForSelector('#gCtr .ctr-row:nth-child(3) .cmd-val:text("1")');
  await a.click('#gCtr .ctr-del');
  await a.click('.vl-dialog-box [data-answer="yes"]');
  await a.waitForFunction(() => document.querySelectorAll('#gCtr .ctr-row').length === 2);

  // dashboard: poison and commander tax on Anna's tile; an own counter as a chip once it is above 0
  const dash = await page('dashboard', { viewport: { width: 1600, height: 900 } });
  await dash.goto(srv.url + '/dash');
  await dash.waitForSelector('.tile:has(.tile-name:text("Anna")) .cmd.poison:has-text("3")');
  await dash.waitForSelector('.tile:has(.tile-name:text("Anna")) .tile-tax:has-text("2")');
  await a.fill('#ctrName', 'Energy');
  await a.click('#ctrAdd');
  await a.click('#gCtr .ctr-row:nth-child(3) .cbtn[data-d="1"]');
  await dash.waitForSelector('.tile:has(.tile-name:text("Anna")) .cmd.ctr:has-text("Energy")');

  // console: the game master corrects Anna's poison
  await tab(gm, 'players');
  const anna = await gm.$eval('#adminPlayers [data-open]', (el) => el.dataset.open);
  await gm.click(`#adminPlayers [data-open="${anna}"]`);
  await gm.click(`[data-ctr="poison|${anna}||1"]`);
  await a.waitForSelector('#gCtr .ctr-row:first-child .cmd-val:text("4")');
}));

test('join form: a free colour is preselected and Join is reachable without scrolling', { skip }, () => run(async () => {
  const a = await phone('Anna');
  await join(a, 'Anna');
  const p = await phone('Ben');
  await p.goto(srv.url + '/play');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  // one colour is chosen, it is not Anna's, and its name is shown
  assert.equal(await p.$$eval('.swatch.sel', (s) => s.length), 1);
  assert.equal(await p.$$eval('.swatch.sel.taken', (s) => s.length), 0);
  assert.notEqual((await p.textContent('#colorName')).trim(), '');
  // the Join button sits inside the first screen
  const box = await p.locator('#joinBtn').boundingBox();
  assert.ok(box.y + box.height <= p.viewportSize().height, `Join at ${box.y}`);
  // joining needs no colour tap
  await p.fill('#nameInput', 'Ben');
  await p.click('#joinBtn');
  await p.waitForSelector('#waitScreen:not(.hidden)');
  assert.equal(await p.evaluate(() => window.scrollY), 0);
}));

test('join form: a random default name, 🎲 picks another', { skip }, () => run(async () => {
  const p = await phone('names');
  await p.goto(srv.url + '/play');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  const first = await p.inputValue('#nameInput');
  assert.ok(first.length > 3, `default name: "${first}"`);
  let other = first;
  for (let i = 0; i < 5 && other === first; i++) {
    await p.click('#rerollName');
    other = await p.inputValue('#nameInput');
  }
  assert.notEqual(other, first);
  assert.match(await p.textContent('#nameCount'), new RegExp(`^${Array.from(other).length}/`));
  // Tapping the field empties it for typing; left empty, the suggestion comes back.
  await p.focus('#nameInput');
  assert.equal(await p.inputValue('#nameInput'), '');
  await p.click('#joinTitle');
  assert.equal(await p.inputValue('#nameInput'), other);
  await p.fill('#nameInput', 'Mo');
  await p.click('#joinTitle');
  await p.focus('#nameInput');
  assert.equal(await p.inputValue('#nameInput'), 'Mo', 'an own name stays');
}));

test('join form: the avatars stay in place, the suggested one first, and without an own name the name follows', { skip }, () => run(async () => {
  const p = await phone('avatars');
  await p.goto(srv.url + '/play');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  const name = () => p.inputValue('#nameInput');
  const grid = () => p.$$eval('#avatarGrid .av-pick', (els) => els.map((e) => e.dataset.avatar));
  // The grid: 16 different avatars, exactly one selected, none shown elsewhere on the form.
  const check = async (what, selected) => {
    const ids = await grid();
    assert.equal(ids.length, 16, what);
    assert.equal(new Set(ids).size, 16, `${what}: no avatar twice`);
    assert.deepEqual(await p.$$eval('#joinScreen .sel[data-avatar]', (els) => els.map((e) => e.dataset.avatar)), [selected || ids[0]], `${what}: selected`);
    assert.equal(await p.$$eval('#joinScreen [data-avatar]', (els) => els.filter((e) => e.offsetParent).length), 16, `${what}: shown only in the grid`);
    return ids;
  };
  const pick = async (n) => {
    const ids = await grid();
    await p.click(`#avatarGrid .av-pick >> nth=${n}`);
    assert.deepEqual(await check(`after picking ${ids[n]}`, ids[n]), ids, 'nothing moves');
    return ids[n];
  };

  const before = await check('at the start');
  assert.ok(await p.evaluate(() => document.querySelector('#avatarGrid').getBoundingClientRect().bottom <= document.querySelector('#palette').getBoundingClientRect().top), 'avatars above the colours');
  assert.equal(await name(), AVATARS.name(before[0], 'en'));

  // Suggested name: it follows the avatar, also back to the first one.
  let id = await pick(5);
  assert.equal(await name(), AVATARS.name(id, 'en'));
  assert.match(await p.textContent('#nameCount'), new RegExp(`^${Array.from(await name()).length}/`));
  assert.equal(await pick(0), before[0]);
  assert.equal(await name(), AVATARS.name(before[0], 'en'));

  // Emptied field.
  await p.focus('#nameInput');
  assert.equal(await name(), '');
  id = await pick(3);
  assert.equal(await name(), AVATARS.name(id, 'en'));

  // An own name stays; once it is deleted, the name of the avatar takes its place.
  await p.fill('#nameInput', 'Mo');
  id = await pick(7);
  assert.equal(await name(), 'Mo');
  await p.fill('#nameInput', '');
  await p.click('#joinTitle');
  assert.equal(await name(), AVATARS.name(id, 'en'));

  // 🎲 deals new ones, again with the suggested one first. A typed avatar name selects that avatar;
  // if it is not offered, it takes the last place.
  const typed = async (text, avatar) => {
    const ids = await grid();
    await p.fill('#nameInput', text);
    assert.deepEqual(await check(`typed ${text}`, avatar), ids.includes(avatar) ? ids : [...ids.slice(0, 15), avatar]);
  };
  do {
    await p.click('#rerollName');
    assert.equal(await name(), AVATARS.name((await check('after 🎲'))[0], 'en'));
  } while ((await grid()).includes('shark-cello'));
  await typed(AVATARS.name((await grid())[8], 'en'), (await grid())[8]);
  await typed('cello shark', 'shark-cello');
  await p.fill('#nameInput', '');
  await p.click('#joinTitle');
  assert.equal(await name(), 'Cello Shark', 'deleted again: the name of the selected avatar');

  // Somebody else takes the selected avatar: only this one is replaced, the new one is selected.
  await p.click('#joinTitle');
  const offered = await grid();
  const other = await srv.connect();
  assert.ok((await call(other, 'player:join', { name: 'Other', color: COLORS[0], avatar: 'shark-cello' })).id);
  await p.waitForSelector('#avatarGrid [data-avatar="shark-cello"]', { state: 'detached' });
  id = (await grid())[15];
  assert.deepEqual((await check('avatar taken', id)).slice(0, 15), offered.slice(0, 15));
  assert.equal(await name(), AVATARS.name(id, 'en'));

  // Editing: the suggested name still follows, an own one does not.
  const edit = async () => { await p.click('#editBtn'); await p.waitForSelector('#joinScreen:not(.hidden)'); };
  const save = async () => { await p.click('#joinBtn'); await p.waitForSelector('#waitScreen:not(.hidden)'); };
  await p.click('.swatch:not(.taken) >> nth=0');
  await save();
  await edit();
  assert.equal((await check('edit'))[0], id);
  id = await pick(4);
  assert.equal(await name(), AVATARS.name(id, 'en'));
  await p.fill('#nameInput', 'Mo');
  await save();
  await edit();
  await p.fill('#nameInput', '');
  await p.click('#joinTitle');
  assert.equal(await name(), AVATARS.name(id, 'en'), 'own name deleted while editing');
  await p.fill('#nameInput', 'Mo');
  await pick(2);
  assert.equal(await name(), 'Mo');
}));

test('each opponent loses life and conceding: phone and dashboard', { skip }, () => run(async () => {
  const gm = await admin(srv);
  const [ben, cara] = await joinPlayers(srv, 2);
  const anna = await phone('Anna');
  await join(anna, 'Anna');
  await call(gm, 'admin:start');
  await anna.waitForSelector('#gameScreen:not(.hidden)');
  const life = (id, n) => nextState(gm, (s) => s.players.find((p) => p.id === id).life === n);
  const dash = await page('dash-drain');
  await dash.goto(srv.url + '/dash');
  await dash.waitForSelector('.tile');

  // 2 from each of the two opponents, the sum for Anna.
  await anna.click('#drnBtn');
  await anna.waitForSelector('#drnSheet:not(.hidden)');
  await anna.click('#drnSheet [data-drn="n"][data-d="1"]');
  await anna.click('#drnSheet [data-drn-gain="sum"]');
  const send = anna.locator('#drnSheet [data-drn-act="send"]');
  assert.equal((await send.textContent()).trim(), 'Apply: −2 each, you +4');
  if (process.env.SHOTS) await anna.screenshot({ path: `${process.env.SHOTS}/drain-phone.png` });
  await send.click();
  await anna.waitForSelector('#drnSheet', { state: 'hidden' });
  await life(ben.id, 38);
  await life(cara.id, 38);
  await anna.waitForFunction(() => document.querySelector('#gLife').textContent === '44');
  await dash.waitForSelector(`.tile[data-id="${ben.id}"] .tile-chg`);
  assert.equal(await dash.textContent(`.tile[data-id="${ben.id}"] .tile-chg`), '−2 Anna');
  // Three players leave one cell free: facts about the game.
  const facts = () => dash.$$eval('.stat-tile dl > div', (l) => l.slice(0, 3).map((d) => d.querySelector('dd').textContent.trim()));
  assert.deepEqual(await facts(), ['Anna → 2 players−2', 'Anna+4', 'Anna → P1−2']);
  assert.match(await dash.textContent('[data-game-time]'), /^\d+:\d\d$/);
  const [stat, ...tiles] = await dash.$$eval('.stat-tile, .tile', (l) => l.sort((a, b) => b.matches('.stat-tile') - a.matches('.stat-tile')).map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.right, r.bottom].map(Math.round); }));
  assert.ok(tiles.every((x) => x[2] <= stat[0] || x[0] >= stat[2] || x[3] <= stat[1] || x[1] >= stat[3]), 'the facts cover no player');
  if (process.env.SHOTS) await dash.screenshot({ path: `${process.env.SHOTS}/stats-dash.png` });
  await anna.click('#undoBtn:not(.off)');
  await life(ben.id, 40);
  await anna.waitForFunction(() => document.querySelector('#gLife').textContent === '40');

  // The console is a button as large as Leave, above it: Leave stays the last thing on the page.
  assert.equal(await anna.textContent('.lead-btn'), 'To the console');
  const [lead, leave] = [await anna.locator('.lead-btn').boundingBox(), await anna.locator('#gameLeave').boundingBox()];
  assert.deepEqual([lead.width, lead.height], [leave.width, leave.height]);
  assert.ok(lead.y + lead.height <= leave.y, 'the console is above Leave');
  // Conceding and leaving are the last things on the page and ask first; the way back stays on the same button.
  if (process.env.SHOTS) await anna.screenshot({ path: `${process.env.SHOTS}/game-phone.png`, fullPage: true });
  assert.equal(await anna.evaluate(() => [...document.querySelectorAll('#gameScreen button, #gameScreen label')]
    .filter((e) => e.offsetParent).every((e) => e.getBoundingClientRect().bottom <= document.querySelector('#gameLeave').getBoundingClientRect().bottom)), true);
  await anna.click('#concedeBtn');
  await anna.click('.vl-dialog [data-answer="yes"]');
  await anna.waitForSelector('#gDead:not(.hidden)');
  assert.equal(await anna.textContent('#gDead'), 'Conceded');
  assert.equal(await anna.isVisible('#drnBtn'), false);
  await dash.waitForSelector('.tile.dead .dead-label');
  assert.equal(await dash.textContent('.tile.dead .dead-label'), 'Conceded');
  if (process.env.SHOTS) await dash.screenshot({ path: `${process.env.SHOTS}/concede-dash.png` });
  assert.equal(await anna.textContent('#concedeBtn'), 'Back in the game');
  await anna.click('#concedeBtn');
  await anna.waitForSelector('#gDead', { state: 'hidden' });
}));

test('lost connection in a running game: the game stays, dimmed and inert, and comes back with the state', { skip }, () => run(async () => {
  const gm = await console_();
  const anna = await phone('Anna');
  // The test holds the connection: while cut, requests fail and open sockets close.
  let cut = false;
  const sockets = [];
  const sentWhileCut = [];
  await anna.route(/\/socket\.io\//, (r) => {
    if (cut) { sentWhileCut.push(r.request().postData() || ''); return r.abort(); }
    return r.continue();
  });
  await anna.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (cut) return ws.close();
    sockets.push(ws);
    ws.connectToServer();
  });
  await join(anna, 'Anna');
  await join(await phone('Ben'), 'Ben');
  await start(gm);
  await anna.waitForSelector('#gameScreen:not(.hidden)');
  cut = true;
  for (const ws of sockets.splice(0)) await ws.close();
  await anna.waitForSelector('#offlineNote:not(.hidden)');
  assert.equal(await anna.textContent('#offlineNote'), 'No connection. Changes do not go through right now.');
  assert.equal(await anna.isVisible('#gameScreen'), true, 'the game stays on screen');
  assert.equal(await anna.$eval('#gLife', (el) => !!el.closest('[inert]')), true);
  assert.equal(await anna.$eval('#gameScreen .g-head', (el) => !!el.closest('[inert]')), false); // the menu is the way out
  assert.equal(await anna.$eval('#gameScreen', (el) => el.classList.contains('offline')), true);
  assert.equal(await anna.isVisible('#connecting'), false);
  // A tap that gets through anyway is not sent, nor kept for later.
  await anna.evaluate(() => document.querySelector('#lifeArea .lbtn').click());
  // Back: the note goes once the state has arrived, the game is live again.
  cut = false;
  await anna.waitForSelector('#offlineNote.hidden', { state: 'attached' });
  assert.equal(await anna.$eval('#gLife', (el) => !!el.closest('[inert]')), false);
  assert.equal(await anna.isVisible('#gameScreen'), true);
  assert.equal(sentWhileCut.some((b) => /player:/.test(b)), false, 'nothing for the server while cut');
  assert.equal(await anna.textContent('#gLife'), '40');
}));

test('lost connection: a state before the hello answer keeps the game on screen (no connecting flash)', { skip }, () => run(async () => {
  const gm = await console_();
  const anna = await phone('Anna');
  const ben = await phone('Ben');
  let cut = false;
  const sockets = [];
  const sentWhileCut = [];
  // In the page: wrap window.io before the page's scripts run, so the socket's emit for
  // player:hello can be held back while window.__holdHello stands (the reconnect may come
  // up by HTTP polling first, so the answer need not pass the WebSocket route at all).
  // play.js wraps socket.emit itself later; that wrapper sits outside this one and keeps working.
  await anna.addInitScript(() => {
    window.__holdHello = false;
    window.__heldHello = null;
    window.__releaseHello = () => {
      const held = window.__heldHello;
      window.__heldHello = null;
      if (held) held.fn(held.answer);
    };
    const wrapSocket = (socket) => {
      if (!socket || socket.__helloWrapped) return socket;
      socket.__helloWrapped = true;
      const emit = socket.emit.bind(socket);
      socket.emit = (event, ...rest) => {
        const cb = rest[rest.length - 1];
        if (event === 'player:hello' && window.__holdHello && typeof cb === 'function') {
          return emit(event, ...rest.slice(0, -1), (answer) => { window.__heldHello = { fn: cb, answer }; });
        }
        return emit(event, ...rest);
      };
      return socket;
    };
    let realIo = null;
    let wrappedIo = null;
    Object.defineProperty(window, 'io', {
      configurable: true,
      get() { return wrappedIo || realIo; },
      set(fn) {
        realIo = fn;
        wrappedIo = (...args) => wrapSocket(fn(...args));
      },
    });
  });
  await anna.route(/\/socket\.io\//, (r) => {
    if (cut) { sentWhileCut.push(r.request().postData() || ''); return r.abort(); }
    return r.continue();
  });
  await anna.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (cut) return ws.close();
    sockets.push(ws);
    ws.connectToServer();
  });
  await join(anna, 'Anna');
  await join(ben, 'Ben');
  await start(gm);
  await anna.waitForSelector('#gameScreen:not(.hidden)');
  const seqBefore = await anna.evaluate(() => VL.pageState.seq);
  cut = true;
  for (const ws of sockets.splice(0)) await ws.close();
  await anna.waitForSelector('#offlineNote:not(.hidden)');
  // While Anna is cut, the game moves on: a newer state waits for her on the reconnect.
  await ben.locator('.lbtn[data-d="1"]').first().click();
  await ben.waitForFunction(() => document.querySelector('#gLife').textContent === '41');
  await anna.evaluate(() => { window.__holdHello = true; });
  cut = false;
  // The state arrives (VL.pageState is newer) while the hello answer is still held back:
  // the game must stay on screen, dimmed and locked — not the connecting screen for a moment.
  await anna.waitForFunction((seq) => VL.pageState && VL.pageState.seq > seq, seqBefore);
  await anna.waitForFunction(() => !!window.__heldHello);
  assert.equal(await anna.evaluate(() => !!window.__heldHello), true, 'the answer to player:hello is held back');
  assert.equal(await anna.isVisible('#gameScreen'), true, 'the game stays on screen');
  assert.equal(await anna.isVisible('#connecting'), false, 'no connecting screen in between');
  assert.equal(await anna.textContent('#offlineNote'), 'No connection. Changes do not go through right now.');
  assert.equal(await anna.$eval('#gLife', (el) => !!el.closest('[inert]')), true, 'still locked');
  // Now the answer comes through: the note goes and the game is live again.
  await anna.evaluate(() => window.__releaseHello());
  await anna.waitForSelector('#offlineNote.hidden', { state: 'attached' });
  assert.equal(await anna.$eval('#gLife', (el) => !!el.closest('[inert]')), false);
  assert.equal(await anna.isVisible('#gameScreen'), true);
  await anna.waitForFunction(() => !document.querySelector('#diceBtn').disabled);
  assert.equal(await anna.isEnabled('#diceBtn'), true, 'the dice button is usable again');
  assert.equal(await anna.textContent('#gLife'), '40');
  assert.equal(sentWhileCut.some((b) => /player:/.test(b)), false, 'nothing for the server while cut');
}));

test('device switch by typing the code of the console', { skip }, () => run(async () => {
  const gm = await console_();
  const old = await phone('old');
  await join(old, 'Anna');
  await join(await phone('other'), 'Ben');
  await start(gm);
  await old.waitForSelector('#gameScreen:not(.hidden)');
  await tab(gm, 'players');
  await gm.click('#adminPlayers [data-open] >> nth=0');
  await gm.click('[data-claim] >> nth=0');
  await gm.waitForSelector('#claimModal[open]');
  const code = (await gm.textContent('#claimCode')).trim();
  assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/);
  const fresh = await phone('new');
  await fresh.goto(srv.url + '/play');
  await fresh.waitForSelector('#joinScreen:not(.hidden)');
  await fresh.click('#claimOpen');
  await fresh.waitForSelector('#closedScreen:not(.hidden)');
  await fresh.fill('#claimInput', 'xxxx-xxxx');
  await fresh.click('#claimBtn');
  await fresh.waitForFunction(() => document.querySelector('#claimErr').textContent !== '');
  assert.equal(await fresh.textContent('#claimErr'), 'The code is invalid or has expired. Please ask the game master for a new one.');
  assert.equal(await fresh.isVisible('#closedScreen'), true, 'still waiting for a code');
  await fresh.fill('#claimInput', ` ${code.toLowerCase()} `);
  await fresh.click('#claimBtn');
  await fresh.waitForSelector('#gameScreen:not(.hidden)');
  assert.match(await fresh.textContent('#gName'), /Anna/);
  await old.waitForSelector('#noticeScreen:not(.hidden)');
}));
