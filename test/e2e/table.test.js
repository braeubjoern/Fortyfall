// One device with several players: the table, its panels and sheets.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { admin, call, nextState, joinPlayers } = require('../helpers');
const { srv, skip, devices, run, page, phone, console_, join, tab, start, layoutBoxes } = require('./browser-kit');

// A device with these players as its seats (seat 1 keeps the normal token key), opened as the table.
async function tableOf(players, options = {}) {
  const p = await page('table', options);
  await p.goto(srv.url + '/about'); // not /play: its first login without a token could remove the tokens set here
  await seatsOn(p, players);
  await p.goto(srv.url + '/play');
  return p;
}

async function seatsOn(p, players) {
  await p.evaluate((list) => {
    localStorage.setItem('vl-seats', JSON.stringify(list.map((x) => x.seat)));
    for (const x of list) localStorage.setItem(x.key, x.token);
  }, players.map((x, i) => ({ seat: String(i + 1), key: i ? `vl-token-${i + 1}` : 'vl-token', token: x.token })));
  await p.reload();
}

// Panels, buttons and the bar of the table in the current window; a list of problems.
const tableProblems = (p) => p.evaluate(() => {
  const out = [];
  const inside = (b) => b.left >= -1 && b.top >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1;
  const hit = (a, b) => !(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5);
  const seats = [...document.querySelectorAll('.seat')];
  seats.forEach((s, i) => {
    const r = s.getBoundingClientRect();
    if (!inside(r)) out.push(`panel ${i + 1} sticks out of the window`);
    seats.slice(i + 1).forEach((o, j) => { if (hit(r, o.getBoundingClientRect())) out.push(`panels ${i + 1} and ${i + j + 2} overlap`); });
    const body = s.querySelector('.seat-body');
    if (body.scrollHeight > body.clientHeight + 1) out.push(`panel ${i + 1} content does not fit`);
    const shown = [...s.querySelectorAll('button')].filter((b) => b.getClientRects().length);
    const flip = s.querySelector('.seat-flip').getBoundingClientRect();
    // The lines between the buttons (the roll, the turn, a status) and the life total keep clear of them.
    for (const l of s.querySelectorAll('.g-life, .s-dice, .s-turn .t-label, .s-status, .s-name, .atk-line')) {
      const range = document.createRange();
      range.selectNodeContents(l);
      const lr = range.getBoundingClientRect();
      if (!lr.width) continue;
      const mid = l.classList.contains('g-life') ? lr.height * 0.2 : 2; // without the empty space above and below the letters
      const box = { left: lr.left, right: lr.right, top: lr.top + mid, bottom: lr.bottom - mid };
      for (const b of shown) if (!b.contains(l) && !l.contains(b) && hit(box, b.getBoundingClientRect())) out.push(`panel ${i + 1}: ${b.textContent.trim() || b.className} covers "${l.textContent.trim()}"`);
    }
    for (const b of shown) {
      const br = b.getBoundingClientRect();
      if (!(br.left >= r.left - 0.5 && br.right <= r.right + 0.5 && br.top >= r.top - 0.5 && br.bottom <= r.bottom + 0.5)) out.push(`panel ${i + 1}: ${b.textContent.trim() || b.className} sticks out`);
      if (b.classList.contains('lbtn') && (br.height < 32 || br.width < 40)) out.push(`panel ${i + 1}: life button ${Math.round(br.width)}x${Math.round(br.height)}`);
      if (!b.classList.contains('seat-flip') && hit(flip, br)) out.push(`panel ${i + 1}: ⟲ covers ${b.textContent.trim() || b.className}`);
    }
    shown.forEach((b, k) => shown.slice(k + 1).forEach((o) => {
      if (hit(b.getBoundingClientRect(), o.getBoundingClientRect())) out.push(`panel ${i + 1}: ${b.textContent.trim()} covers ${o.textContent.trim()}`);
    }));
  });
  const bar = document.querySelector('.table-bar');
  if (!bar.classList.contains('hidden')) {
    const br = bar.getBoundingClientRect();
    const x = (br.left + br.right) / 2, y = (br.top + br.bottom) / 2, near = (a, b) => Math.abs(a - b) < 6;
    const corner = seats.some((s) => { const r = s.getBoundingClientRect(); return (near(r.left, x) || near(r.right, x) || (seats.length === 2 && near((r.left + r.right) / 2, x))) && (near(r.top, y) || near(r.bottom, y)); });
    if (!corner) out.push('the bar is not where panels meet');
    for (const b of document.querySelectorAll('.seat button')) {
      if (b.getClientRects().length && hit(br, b.getBoundingClientRect())) out.push(`the bar covers ${b.textContent.trim() || b.className}`);
    }
  }
  return out;
});

test('shared phone: the table shows one panel per player', { skip }, () => run(async () => {
  const gm = await console_();
  const p = await phone('shared');
  await join(p, 'Anna');
  // A phone starts with one player; another one can be added right there.
  await p.waitForSelector('#waitScreen .seat-add:not(.hidden)');
  // Anna adds a second player: /play becomes the table, the new seat joins on its own page.
  await p.click('#waitScreen .seat-add');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  // Back to the table: Anna waits, the new seat can join.
  await p.click('#seatBar a');
  await p.waitForSelector('.seat:nth-child(1)[data-mode="wait"]');
  assert.equal(await p.$$eval('.seat', (s) => s.length), 2);
  await p.click('.seat:nth-child(2) [data-act="join"]');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  assert.match(await p.textContent('#seatBarText'), /2/);
  await p.fill('#nameInput', 'Ben');
  await p.click('.swatch:not(.taken) >> nth=0');
  await p.click('#joinBtn');
  await p.waitForSelector('.seat:nth-child(2)[data-mode="wait"]');
  assert.equal(await p.textContent('.seat:nth-child(2) .seat-name'), 'Ben');

  await start(gm);
  await p.waitForSelector('.seat:nth-child(2)[data-mode="game"]');
  await p.click('.seat:nth-child(2) .lbtn[data-d="-5"]');
  await p.waitForSelector('.seat:nth-child(2) .g-life:text("35")');
  assert.equal(await p.textContent('.seat:nth-child(1) .g-life'), '40');
  // Nothing to scroll in the game: every panel fits.
  for (const fit of await p.$$eval('.seat-body', (els) => els.map((e) => e.scrollHeight <= e.clientHeight + 1))) assert.ok(fit);

  // Commander damage opens inside the panel; it costs life by default.
  await p.click('.seat:nth-child(1) [data-act="cmd"]');
  await p.click('.seat:nth-child(1) .seat-ov .cbtn[data-d="1"]');
  await p.waitForSelector('.seat:nth-child(1) .g-life:text("39")');
  assert.equal(await p.textContent('.seat:nth-child(1) .seat-ov .cmd-val'), '1');
  // Own counters in the same sheet: typing survives an update from elsewhere, Enter adds,
  // an error shows in the sheet and keeps it open.
  await p.fill('.seat:nth-child(1) .ctr-input', 'Energy');
  await tab(gm, 'players');
  const anna = await gm.$eval('#adminPlayers [data-open]', (el) => el.dataset.open);
  await gm.click(`#adminPlayers [data-open="${anna}"]`);
  await gm.click(`[data-ctr="poison|${anna}||1"]`);
  await p.waitForSelector('.seat:nth-child(1) .seat-ov .ctr-row:first-child .cmd-val:text("1")');
  assert.equal(await p.inputValue('.seat:nth-child(1) .ctr-input'), 'Energy', 'typed text kept');
  await p.press('.seat:nth-child(1) .ctr-input', 'Enter');
  await p.waitForSelector('.seat:nth-child(1) .seat-ov .ctr-row:has-text("Energy")');
  await p.fill('.seat:nth-child(1) .ctr-input', '   ');
  await p.press('.seat:nth-child(1) .ctr-input', 'Enter');
  await p.waitForSelector('.seat:nth-child(1) .seat-ov .ctr-err:not(:empty)');
  assert.equal(await p.isVisible('.seat:nth-child(1) .sheet-close'), true, 'the sheet stays open');
  await p.click('.seat:nth-child(1) .sheet-close');
  assert.equal(await p.isVisible('.seat:nth-child(1) .seat-ov'), false);

  // Two players sit opposite each other. ⟲ turns one panel only, and stays after a reload.
  const turned = () => p.$$eval('.seat', (s) => s.map((e) => e.classList.contains('rot')));
  assert.deepEqual(await turned(), [true, false]);
  await p.click('.seat:nth-child(2) .seat-flip');
  assert.deepEqual(await turned(), [true, true]);
  await p.click('.seat:nth-child(2) .seat-flip');
  assert.deepEqual(await turned(), [true, false]);
  await p.click('.seat:nth-child(1) .seat-flip');
  await p.click('.seat:nth-child(2) .seat-flip');
  assert.deepEqual(await p.$$eval('.seat', (s) => s.map((e) => e.classList.contains('rot'))), [false, true]);
  await p.reload();
  await p.waitForSelector('.seat:nth-child(2)[data-mode="game"]');
  assert.deepEqual(await p.$$eval('.seat', (s) => s.map((e) => e.classList.contains('rot'))), [false, true]);
}));

test('markers: the seat sheet of a shared phone has the chips', { skip }, () => run(async () => {
  const gm = await console_();
  const dash = await page('dashboard', { viewport: { width: 1600, height: 900 } });
  await dash.goto(srv.url + '/dash');
  const p = await phone('shared');
  await join(p, 'Anna');
  await p.click('#waitScreen .seat-add');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  await p.click('#seatBar a');
  await p.click('.seat:nth-child(2) [data-act="join"]');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  await p.fill('#nameInput', 'Ben');
  await p.click('.swatch:not(.taken) >> nth=0');
  await p.click('#joinBtn');
  await p.waitForSelector('.seat:nth-child(2)[data-mode="wait"]');
  await start(gm);
  await p.waitForSelector('.seat:nth-child(2)[data-mode="game"]');
  await p.click('.seat:nth-child(2) [data-act="cmd"]');
  await p.click('.seat:nth-child(2) .seat-ov .mk-chip[data-mk="initiative"]');
  await p.waitForSelector('.seat:nth-child(2) .seat-ov .mk-chip[data-mk="initiative"].on');
  await dash.waitForFunction(() => {
    const tile = [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === 'Ben');
    return tile && !!tile.querySelector('.tile-mk .ico-initiative');
  });
}));

test('changes: every seat of a shared phone has its own undo', { skip }, () => run(async () => {
  const gm = await console_();
  const p = await phone('shared');
  await join(p, 'Anna');
  await p.click('#waitScreen .seat-add');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  await p.click('#seatBar a');
  await p.click('.seat:nth-child(2) [data-act="join"]');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  await p.fill('#nameInput', 'Ben');
  await p.click('.swatch:not(.taken) >> nth=0');
  await p.click('#joinBtn');
  await p.waitForSelector('.seat:nth-child(2)[data-mode="wait"]');
  await start(gm);
  await p.waitForSelector('.seat:nth-child(2)[data-mode="game"]');
  const vis = (n) => p.$eval(`.seat:nth-child(${n}) [data-act="undo"]`, (b) => !b.disabled && !b.classList.contains('off')); // always shown, only dimmed
  assert.equal(await vis(1), false);
  const seatBox = () => layoutBoxes(p, ['.lbtn[data-d="-5"]', '.lbtn[data-d="1"]', '.s-life', '.s-cmd'].map((q) => '.seat:nth-child(2) ' + q));
  const sBefore = await seatBox();
  await p.click('.seat:nth-child(2) .lbtn[data-d="-5"]');
  await p.waitForSelector('.seat:nth-child(2) [data-act="undo"]:not(.off)');
  assert.deepEqual(await seatBox(), sBefore, 'the life buttons do not move when the undo button comes on');
  assert.equal(await vis(1), false, 'the other seat has nothing to undo');
  await p.click('.seat:nth-child(2) [data-act="undo"]');
  await p.waitForSelector('.seat:nth-child(2) .g-life:text("40")');
  await p.waitForSelector('.seat:nth-child(2) [data-act="undo"].off:disabled');
  assert.deepEqual(await seatBox(), sBefore, 'nor when it goes off');
}));

test('each opponent loses life and conceding: inside a seat of a shared phone', { skip }, () => run(async () => {
  const gm = await admin(srv);
  const p = await phone('shared-drain');
  await join(p, 'Anna');
  await p.click('#waitScreen .seat-add');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  await p.click('#seatBar a');
  await p.click('.seat:nth-child(2) [data-act="join"]');
  await p.waitForSelector('#joinScreen:not(.hidden)');
  await p.fill('#nameInput', 'Ben');
  await p.click('.swatch:not(.taken) >> nth=0');
  await p.click('#joinBtn');
  await p.waitForSelector('.seat:nth-child(2)[data-mode="wait"]');
  await call(gm, 'admin:start');
  await p.waitForSelector('.seat:nth-child(2)[data-mode="game"]');
  const A = '.seat:nth-child(1)';
  await p.click(`${A} [data-f="cmd"]`);
  await p.click(`${A} [data-act="drn-open"]`);
  await p.click(`${A} [data-drn-gain="once"]`);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/drain-seat.png` });
  await p.click(`${A} [data-drn-act="send"]`);
  await nextState(gm, (s) => s.players.map((x) => x.life).join() === '41,39');
  await p.click(`${A} [data-f="cmd"]`);
  await p.click(`${A} [data-act="concede"]`);
  await p.click(`${A} [data-act="ask-yes"]`);
  await nextState(gm, (s) => s.players[0].conceded);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/concede-seat.png` });
  await p.click(`${A} .s-back`);
  await nextState(gm, (s) => !s.players[0].conceded);
}));

test('large screen: eight players on one device', { skip }, () => run(async () => {
  const gm = await admin(srv);
  await call(gm, 'admin:settings', { parts: { attack: true }, turnTimer: 120 });
  const players = await joinPlayers(srv, 8);
  await call(gm, 'admin:start');
  const p = await tableOf(players, { viewport: { width: 1024, height: 768 } });
  await p.waitForSelector('.seat:nth-child(8)[data-mode="game"]');
  assert.equal(await p.$eval('.table', (t) => t.dataset.n), '8');
  for (const viewport of [{ width: 1024, height: 768 }, { width: 768, height: 1024 }, { width: 1366, height: 1024 }, { width: 600, height: 960 }]) {
    await p.setViewportSize(viewport);
    assert.deepEqual(await tableProblems(p), [], JSON.stringify(viewport));
  }
  await p.setViewportSize({ width: 1024, height: 768 });
  await p.click('.seat:nth-child(8) .lbtn[data-d="1"]');
  await p.waitForSelector('.seat:nth-child(8) .g-life:text("41")');
  assert.deepEqual(await p.$$eval('.seat .g-life', (els) => els.map((e) => e.textContent.trim())), ['40', '40', '40', '40', '40', '40', '40', '41']);
}));

test('table: on a small phone nothing in a panel covers anything else, in both orientations', { skip }, async () => {
  for (const n of [2, 3, 4]) for (const turnTimer of [0, 120]) await run(async () => {
    const gm = await admin(srv);
    await call(gm, 'admin:settings', { parts: { attack: true }, turnTimer });
    const players = await joinPlayers(srv, n);
    await call(gm, 'admin:start');
    const p = await tableOf(players, { viewport: { width: 667, height: 375 } });
    await p.waitForSelector(`.seat:nth-child(${n})[data-mode="game"]`);
    const [a, b] = players;
    const sizes = [[667, 375], [667, 331], [740, 360], [844, 390], [915, 412], [375, 667], [390, 844], [430, 932], [360, 640]];
    const bad = [];
    const check = async (what) => {
      for (const [width, height] of sizes) {
        await p.setViewportSize({ width, height });
        bad.push(...(await tableProblems(p)).map((x) => `${n} seats, timer ${turnTimer}, ${what}, ${width}x${height}: ${x}`));
      }
    };
    await check('start');
    if (turnTimer) { // with the line of the turn, its timer and its buttons
      await call(gm, 'admin:table', { action: 'autofill' });
      await call(gm, 'admin:turn', { action: 'fixOrder' });
      const { turn } = await nextState(gm, (st) => st.turn.status === 'confirm');
      for (const id of turn.order) await call(players.find((x) => x.id === id).socket, 'player:confirmOrder', { ok: true });
      await p.waitForSelector('.seat .s-end');
      await check('turn');
    }
    // Undo, commander damage and the line of a roll at the same time
    assert.deepEqual(await call(a.socket, 'player:cmd', { fromId: b.id, delta: 1 }), { ok: true });
    assert.deepEqual(await call(b.socket, 'player:roll', { kind: 'coin' }), { ok: true });
    await p.waitForSelector('.seat:nth-child(1) [data-act="undo"]:not(.off)');
    await p.waitForFunction(() => /(Heads|Tails)$/.test(document.querySelector('.s-dice').textContent));
    await check('undo and roll');
    if (n > 2) return assert.deepEqual(bad, []); // no attack button with more than two players on the device
    assert.deepEqual(await call(a.socket, 'player:attack', { to: b.id, dmg: 5 }), { ok: true });
    await p.waitForSelector('.seat:nth-child(1) .atk-withdraw');
    await p.waitForSelector('.seat:nth-child(2) .blk-card');
    await p.evaluate(() => document.querySelectorAll('.seat-ov').forEach((o) => o.remove())); // the block dialog covers its panel on purpose
    await check('attack');
    assert.deepEqual(bad, []);
  });
});

for (const n of [5, 6, 7]) {
  test(`table: ${n} seats fit in the window, the bar covers no button`, { skip }, () => run(async () => {
    const gm = await admin(srv);
    await call(gm, 'admin:settings', { parts: { attack: true }, turnTimer: 120 });
    const players = await joinPlayers(srv, n);
    const p = await tableOf(players, { viewport: { width: 1024, height: 768 } });
    await p.waitForSelector(`.seat:nth-child(${n})[data-mode="wait"]`);
    for (const viewport of [{ width: 1024, height: 768 }, { width: 768, height: 1024 }]) {
      await p.setViewportSize(viewport);
      await p.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); })); // the panels turn with the window
      assert.deepEqual(await tableProblems(p), [], `lobby ${JSON.stringify(viewport)}`);
    }
    await call(gm, 'admin:start');
    await p.waitForSelector(`.seat:nth-child(${n})[data-mode="game"]`);
    for (const viewport of [{ width: 1024, height: 768 }, { width: 768, height: 1024 }]) {
      await p.setViewportSize(viewport);
      await p.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); })); // the panels turn with the window
      assert.deepEqual(await tableProblems(p), [], `game ${JSON.stringify(viewport)}`);
    }
  }));
}

test('table on a phone: the add button goes after the fourth player', { skip }, () => run(async () => {
  const players = await joinPlayers(srv, 4);
  const p = await tableOf(players.slice(0, 3), { ...devices['iPhone 13'] });
  await p.waitForSelector('.seat:nth-child(3)[data-mode="wait"]');
  assert.equal(await p.isVisible('.table-bar [data-bar="add"]'), true, 'a phone takes a third player');
  await seatsOn(p, players);
  await p.waitForSelector('.seat:nth-child(4)[data-mode="wait"]');
  assert.equal(await p.isVisible('.table-bar [data-bar="add"]'), false, 'four is the phone limit');
}));

test('table: a free panel follows a change of the language', { skip }, () => run(async () => {
  const gm = await admin(srv);
  const players = await joinPlayers(srv, 2);
  const p = await tableOf([...players, { token: '' }], { viewport: { width: 1024, height: 768 } });
  const free = '.seat:nth-child(3)[data-mode="join"]';
  await p.waitForSelector(free);
  await call(gm, 'admin:settings', { language: 'de' });
  await p.waitForFunction(() => window.I18N.lang === 'de');
  assert.deepEqual(await p.$eval(free, (el) => [...el.querySelectorAll('h2, button:not(.seat-flip)')].map((x) => x.textContent)),
    await p.evaluate(() => [I18N.t('table.player', { n: 3 }), I18N.t('join.submit'), I18N.t('seat.remove')]));
}));

test('table on a phone with 4 seats: Undo and More share a line in every panel, in every language', { skip }, () => run(async () => {
  const gm = await admin(srv);
  const players = await joinPlayers(srv, 4);
  await call(gm, 'admin:start');
  const p = await tableOf(players, { ...devices['iPhone 13'] });
  await p.waitForSelector('.seat:nth-child(4)[data-mode="game"]');
  for (const language of ['en', 'de']) {
    await call(gm, 'admin:settings', { language });
    await p.waitForFunction((l) => window.I18N.lang === l, language);
    const texts = await p.$eval('.seat:nth-child(4)', (el) => [el.querySelector('.undo-btn').textContent, el.querySelector('.undo-btn').getAttribute('aria-label'), el.querySelector('.s-cmd').textContent.trim(), el.querySelector('.seat-flip').getAttribute('aria-label')]);
    assert.deepEqual(texts, await p.evaluate(() => [I18N.t('undo'), I18N.t('undo'), I18N.t('table.cmd'), I18N.t('seat.flip')]), `the panel speaks ${language}`);
    for (const [width, height] of [[390, 700], [360, 640], [320, 568]]) {
      await p.setViewportSize({ width, height });
      await p.waitForSelector('.seat:nth-child(4) .undo-btn.off');
      // Undo is always there: dimmed and disabled while there is nothing to undo, and with More it fills the row.
      const idle = await p.$$eval('.seat', (seats) => seats.map((seat) => {
        const u = seat.querySelector('.undo-btn');
        const [undo, more, acts] = [u, seat.querySelector('.s-cmd'), seat.querySelector('.s-acts')].map((e) => e.getBoundingClientRect());
        const pad = parseFloat(getComputedStyle(seat.querySelector('.s-acts')).paddingLeft) + parseFloat(getComputedStyle(seat.querySelector('.s-acts')).paddingRight);
        return [getComputedStyle(u).visibility, u.disabled, Math.abs((Math.max(undo.right, more.right) - Math.min(undo.left, more.left)) - (acts.width - pad)) < 2];
      }));
      assert.deepEqual(idle, idle.map(() => ['visible', true, true]), `${language} ${width}: Undo shown and disabled, the row full`);
      await p.click('.seat:nth-child(4) .lbtn[data-d="1"]');
      await p.waitForSelector('.seat:nth-child(4) .undo-btn:not(.off)');
      assert.equal(await p.$eval('.seat:nth-child(4) .undo-btn', (b) => b.disabled), false);
      if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/seat-${language}-${width}.png` });
      const bad = await p.$$eval('.seat', (seats) => seats.flatMap((seat) => {
        const s = seat.getBoundingClientRect();
        const [undo, more] = ['.undo-btn', '.s-cmd'].map((q) => seat.querySelector(q).getBoundingClientRect());
        const cut = [...seat.querySelectorAll('.s-acts button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => `cut: ${b.textContent}`);
        return [...cut, Math.min(undo.left, more.left) >= s.left && Math.max(undo.right, more.right) <= s.right ? '' : 'outside',
          (undo.right <= more.left || more.right <= undo.left) && Math.abs(undo.top + undo.bottom - more.top - more.bottom) < 4 ? '' : 'not in one line',
          undo.width >= 40 ? '' : 'undo is too small to tap',
          seat.querySelector('.seat-body').scrollHeight <= seat.querySelector('.seat-body').clientHeight + 1 ? '' : 'the panel scrolls'].filter(Boolean);
      }));
      assert.deepEqual(bad, [], `${language} ${width}`);
    }
  }
}));

test('table: the add button follows a changed window size', { skip }, () => run(async () => {
  const players = await joinPlayers(srv, 4);
  const p = await tableOf(players, { viewport: { width: 1024, height: 768 } });
  await p.waitForSelector('.seat:nth-child(4)[data-mode="wait"]');
  assert.equal(await p.isVisible('.table-bar [data-bar="add"]'), true, 'a large screen takes a fifth player');
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForSelector('.table-bar [data-bar="add"]', { state: 'hidden' });
  await p.setViewportSize({ width: 1024, height: 768 });
  await p.waitForSelector('.table-bar [data-bar="add"]', { state: 'visible' });
}));
