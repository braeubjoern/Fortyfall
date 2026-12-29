// Attack button: send, block, undo, on a shared phone and on the dashboard.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const VL = require('../../public/common.js');
const { admin, call, nextState, joinPlayers } = require('../helpers');
const { srv, skip, run, page, phone, console_, join, tab, start } = require('./browser-kit');

test('direct attack: send, block, undo', { skip }, () => run(async () => {
  const gm = await admin(srv);
  await call(gm, 'admin:settings', { parts: { attack: true } });
  const anna = await phone('Anna');
  const ben = await phone('Ben');
  await join(anna, 'Anna');
  await join(ben, 'Ben');
  await call(gm, 'admin:start');
  await anna.waitForSelector('#gameScreen:not(.hidden)');
  await ben.waitForSelector('#gameScreen:not(.hidden)');
  const st = await nextState(gm, (s) => s.players.length === 2);
  const benId = st.players.find((p) => p.name === 'Ben').id;
  const annaId = st.players.find((p) => p.name === 'Anna').id;

  // Anna opens the sheet: Cancel is as big as Attack.
  await anna.click('#atkBtn');
  await anna.waitForSelector('#atkSheet:not(.hidden)');
  const send = anna.locator('#atkSheet [data-atk-act="send"]');
  const cancel = anna.locator('#atkSheet [data-atk-act="cancel"]');
  assert.equal((await send.textContent()).trim(), 'Attack');
  assert.equal((await cancel.textContent()).trim(), 'Cancel');
  const bs = await send.boundingBox();
  const bc = await cancel.boundingBox();
  assert.ok(Math.abs(bs.height - bc.height) < 1 && Math.abs(bs.width - bc.width) < 1, `cancel ${bc.width}x${bc.height} vs attack ${bs.width}x${bs.height}`);
  // Escape closes it without attacking.
  await anna.keyboard.press('Escape');
  await anna.waitForSelector('#atkSheet:not([open])', { state: 'attached' });

  // Ben, damage 7, of which commander damage 3.
  await anna.click('#atkBtn');
  await anna.click(`#atkSheet [data-atk-to="${benId}"]`);
  for (let i = 0; i < 6; i++) await anna.click('#atkSheet [data-atk="dmg"][data-d="1"]');
  for (let i = 0; i < 3; i++) await anna.click('#atkSheet [data-atk="cmd"][data-d="1"]');
  assert.equal(await anna.textContent('#atkSheet [data-atk-val="dmg"]'), '7');
  assert.equal(await anna.textContent('#atkSheet [data-atk-val="cmd"]'), '3');
  assert.equal(await anna.$('#atkSheet [data-atk-slot]'), null, 'no commander choice with one commander');
  await send.click();
  await anna.waitForSelector('#atkSheet:not([open])', { state: 'attached' });
  await anna.waitForFunction(() => /Ben: 7 \(3 commander\).*waiting/.test(document.querySelector('#atkOut').textContent));
  assert.ok(await anna.isVisible('#atkOut [data-atk-act="withdraw"]'));

  // Ben answers: two steppers starting at 0, a live confirm button with focus.
  await ben.waitForSelector('#blkBox:not(.hidden)');
  assert.equal((await ben.textContent('#blkBox .blk-text')).trim(), 'Anna attacks you: 7 damage, 3 of it commander damage.');
  const confirm = '#blkBox [data-blk-act="confirm"]';
  assert.equal((await ben.textContent(confirm)).trim(), 'Confirm: −7 life +3 commander damage');
  assert.ok(await ben.$eval(confirm, (b) => document.activeElement === b), 'confirm has the focus');
  assert.equal(await ben.textContent('#blkBox [data-blk-val="block"]'), '0');
  assert.equal(await ben.textContent('#blkBox [data-blk-val="blockCmd"]'), '0');
  // Block everything fills both steppers, nothing is sent before Confirm.
  await ben.click('#blkBox [data-blk-act="all"]');
  assert.equal((await ben.textContent(confirm)).trim(), 'Confirm: no damage');
  assert.ok(await ben.isDisabled('#blkBox [data-blk-act="all"]'));
  for (let i = 0; i < 3; i++) await ben.click('#blkBox [data-blk="block"][data-d="-1"]');
  for (let i = 0; i < 2; i++) await ben.click('#blkBox [data-blk="blockCmd"][data-d="-1"]');
  assert.equal((await ben.textContent(confirm)).trim(), 'Confirm: −5 life +2 commander damage');
  await ben.click(confirm);
  await ben.waitForSelector('#blkBox:not([open])', { state: 'attached' });
  await ben.waitForSelector('#gLife:text("35")');
  let s = await nextState(gm, (x) => x.players.find((p) => p.id === benId).life === 35);
  assert.equal(VL.cmdValue(s.players.find((p) => p.id === benId), annaId), 2);
  await anna.waitForFunction(() => document.querySelector('#atkOut').textContent.trim() === '');

  // Ben's Undo reverts the whole attack.
  await ben.click('#undoBtn');
  await ben.waitForSelector('#gLife:text("40")');
  s = await nextState(gm, (x) => x.players.find((p) => p.id === benId).life === 40);
  assert.equal(VL.cmdValue(s.players.find((p) => p.id === benId), annaId), 0);

  // Anna attacks again and withdraws: Ben's dialog goes away.
  await anna.click('#atkBtn');
  await anna.click(`#atkSheet [data-atk-to="${benId}"]`);
  await anna.click('#atkSheet [data-atk-act="send"]');
  await ben.waitForSelector('#blkBox:not(.hidden)');
  assert.equal((await ben.textContent('#blkBox .blk-text')).trim(), 'Anna attacks you: 1 damage.');
  assert.equal(await ben.isVisible('#blkBox [data-blk="blockCmd"]'), false, 'no commander stepper without commander damage');
  await ben.click('#blkBox [data-blk="block"][data-d="1"]');
  assert.equal((await ben.textContent(confirm)).trim(), 'Confirm: no damage');
  await anna.click('#atkOut [data-atk-act="withdraw"]');
  await ben.waitForSelector('#blkBox:not([open])', { state: 'attached' });
  assert.equal(await ben.textContent('#gLife'), '40');

  // Ben asks to cancel; Anna declines, then accepts when he asks again.
  await anna.click('#atkBtn');
  await anna.click(`#atkSheet [data-atk-to="${benId}"]`);
  await anna.click('#atkSheet [data-atk-act="send"]');
  await ben.waitForSelector('#blkBox:not(.hidden)');
  const askCancel = '#blkBox [data-blk-act="cancel"]';
  assert.equal((await ben.textContent(askCancel)).trim(), 'Ask to cancel');
  await ben.click(askCancel);
  await ben.waitForFunction(() => /Waiting for Anna to agree/.test(document.querySelector('#blkBox').textContent));
  assert.ok(await ben.$eval(askCancel, (b) => b.disabled), 'asked once');
  await anna.waitForFunction(() => /Asks to cancel/.test(document.querySelector('#atkOut').textContent));
  assert.equal((await anna.textContent('#atkOut [data-atk-act="withdraw"]')).trim(), 'Cancel attack');
  await anna.click('#atkOut [data-atk-act="keep"]');
  await ben.waitForFunction(() => !/Waiting for Anna/.test(document.querySelector('#blkBox').textContent));
  await ben.waitForSelector(`${askCancel}:not([disabled])`);
  await ben.click(askCancel);
  await anna.waitForSelector('#atkOut [data-atk-act="keep"]');
  await anna.click('#atkOut [data-atk-act="withdraw"]');
  await ben.waitForSelector('#blkBox:not([open])', { state: 'attached' });
  assert.equal(await ben.textContent('#gLife'), '40');

  // Back to the lobby with the dialog open: it goes with the game screen (no Tab trap left behind).
  await anna.click('#atkBtn');
  await anna.click(`#atkSheet [data-atk-to="${benId}"]`);
  await anna.click('#atkSheet [data-atk-act="send"]');
  await ben.waitForSelector('#blkBox:not(.hidden)');
  await call(gm, 'admin:toLobby');
  await ben.waitForSelector('#waitScreen:not(.hidden)');
  assert.ok(await ben.$eval('#blkBox', (el) => !el.open), 'dialog closed in the lobby');
  await call(gm, 'admin:start');
  await anna.waitForSelector('#atkBtn:not(.hidden)');

  // Mode off: no attack button.
  await call(gm, 'admin:settings', { parts: { attack: false } });
  await anna.waitForSelector('#atkBtn', { state: 'hidden' });
}));

test('direct attack: undo inside the block dialog, quiet repeat withdraw', { skip }, () => run(async () => {
  const gm = await admin(srv);
  await call(gm, 'admin:settings', { parts: { attack: true } });
  const anna = await phone('Anna');
  const ben = await phone('Ben');
  const cara = await phone('Cara');
  await join(anna, 'Anna');
  await join(ben, 'Ben');
  await join(cara, 'Cara');
  await call(gm, 'admin:start');
  for (const q of [anna, ben, cara]) await q.waitForSelector('#gameScreen:not(.hidden)');
  const st = await nextState(gm, (s) => s.players.length === 3);
  const benId = st.players.find((p) => p.name === 'Ben').id;
  const attack = async (q, dmg) => {
    await q.click('#atkBtn');
    await q.click(`#atkSheet [data-atk-to="${benId}"]`);
    for (let i = 1; i < dmg; i++) await q.click('#atkSheet [data-atk="dmg"][data-d="1"]');
    await q.click('#atkSheet [data-atk-act="send"]');
    await q.waitForSelector('#atkSheet:not([open])', { state: 'attached' });
  };
  await attack(anna, 3);
  await ben.waitForSelector('#blkBox:not(.hidden)');
  assert.equal(await ben.isVisible('#blkBox [data-blk-act="undo"]'), false, 'nothing to undo yet');
  await attack(cara, 2);
  await ben.click('#blkBox [data-blk-act="confirm"]');
  await ben.waitForSelector('#gLife:text("37")');
  // The second attack's dialog is open and covers the Undo button: it has its own.
  await ben.waitForFunction(() => /Cara/.test(document.querySelector('#blkBox .blk-text').textContent));
  const undo = ben.locator('#blkBox [data-blk-act="undo"]');
  await undo.waitFor();
  assert.equal((await undo.textContent()).trim(), 'Undo');
  const ub = await undo.boundingBox();
  assert.ok(ub.height >= 44, `undo is ${ub.height}px high`);
  const cb = await ben.locator('#blkBox [data-blk-act="confirm"]').boundingBox();
  assert.ok(ub.width >= cb.width - 1, 'undo is as wide as confirm');
  await undo.click();
  await ben.waitForSelector('#gLife:text("40")');
  assert.equal(await ben.isVisible('#blkBox'), true, 'the second dialog stays open');
  assert.equal(await ben.isVisible('#blkBox [data-blk-act="undo"]'), false, 'one undo per change');
  assert.match(await ben.textContent('#blkBox .blk-text'), /Cara/);
  await ben.click('#blkBox [data-blk-act="confirm"]');
  await ben.waitForSelector('#gLife:text("38")');

  // A second tap on Withdraw while the attack is already gone shows no error.
  await attack(anna, 1);
  await ben.waitForSelector('#blkBox:not(.hidden)');
  await anna.evaluate(() => {
    const b = document.querySelector('#atkOut [data-atk-act="withdraw"]');
    b.click();
    b.disabled = false; // a re-render re-enables it before the ack
    b.click();
  });
  await ben.waitForSelector('#blkBox:not([open])', { state: 'attached' });
  await anna.waitForTimeout(300);
  assert.equal((await anna.textContent('#undoErr')).trim(), '', 'no error for the repeat tap');
}));

test('direct attack: on a shared phone sheet and dialog stay inside their seats', { skip }, () => run(async () => {
  const gm = await admin(srv);
  await call(gm, 'admin:settings', { parts: { attack: true } });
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
  await call(gm, 'admin:start');
  await p.waitForSelector('.seat:nth-child(2)[data-mode="game"]');
  const st = await nextState(gm, (s) => s.phase === 'running');
  const anna = st.players.find((x) => x.name === 'Anna');
  const A = '.seat:nth-child(1)';
  const B = '.seat:nth-child(2)';

  // Anna opens her sheet: Ben is the only opponent; Cancel is as big as Attack.
  await p.click(`${A} [data-act="atk-open"]`);
  await p.waitForSelector(`${A} .seat-ov [data-atk-act="send"]`);
  assert.equal(await p.isVisible(`${B} .seat-ov`), false, 'nothing over the other seat');
  const bs = await p.locator(`${A} [data-atk-act="send"]`).boundingBox();
  const bc = await p.locator(`${A} [data-atk-act="cancel"]`).boundingBox();
  assert.ok(Math.abs(bs.height - bc.height) < 1 && Math.abs(bs.width - bc.width) < 1, `cancel ${bc.width}x${bc.height} vs attack ${bs.width}x${bs.height}`);
  for (let i = 0; i < 3; i++) await p.click(`${A} [data-atk="dmg"][data-d="1"]`);
  // An update from elsewhere keeps the half-filled sheet and the focus.
  await call(gm, 'admin:life', { id: anna.id, delta: -1 });
  await p.waitForSelector(`${A} .g-life:text("39")`);
  assert.equal(await p.textContent(`${A} [data-atk-val="dmg"]`), '4');
  assert.ok(await p.$eval(`${A} [data-atk="dmg"][data-d="1"]`, (b) => document.activeElement === b), 'focus kept');
  await p.click(`${A} [data-atk-act="send"]`);
  await p.waitForSelector(`${A} .seat-ov`, { state: 'hidden' });
  await p.waitForFunction((q) => /Ben: 4.*waiting/.test(document.querySelector(q).textContent), `${A} .s-atk-out`);

  // Ben's dialog only inside Ben's seat; Anna's seat stays usable.
  await p.waitForSelector(`${B} .seat-ov [data-blk-act="confirm"]`);
  assert.equal(await p.$$eval('[data-blk-act]', (els) => els.filter((e) => !e.closest('.seat:nth-child(2)')).length), 0);
  assert.equal(await p.isVisible('#blkBox'), false, 'not the phone dialog over the table');
  assert.equal(await p.isVisible(`${A} .seat-ov`), false);
  assert.equal(await p.isVisible(`${B} [data-blk="blockCmd"]`), false, 'no commander stepper without commander damage');
  await p.click(`${B} [data-blk="block"][data-d="1"]`);
  await p.click(`${A} .lbtn[data-d="-1"]`);
  await p.waitForSelector(`${A} .g-life:text("38")`);
  assert.equal(await p.textContent(`${B} [data-blk-val="block"]`), '1', 'the stepper survives the update');
  assert.equal((await p.textContent(`${B} [data-blk-act="confirm"]`)).trim(), 'Confirm: −3 life');
  await p.click(`${B} [data-blk-act="confirm"]`);
  await p.waitForSelector(`${B} .g-life:text("37")`);
  await p.waitForSelector(`${B} .seat-ov`, { state: 'hidden' });
  await p.waitForFunction((q) => document.querySelector(q).textContent.trim() === '', `${A} .s-atk-out`);
  for (const fit of await p.$$eval('.seat-body', (els) => els.map((e) => e.scrollHeight <= e.clientHeight + 1))) assert.ok(fit);

  // Mode off: no attack button.
  await call(gm, 'admin:settings', { parts: { attack: false } });
  await p.waitForSelector(`${A} [data-act="atk-open"]`, { state: 'hidden' });
}));

test('direct attack: dashboard badge and console', { skip }, () => run(async () => {
  const dash = await page('dashboard', { viewport: { width: 1600, height: 900 } });
  await dash.goto(srv.url + '/dash');
  const gm = await console_();
  // The switch turns the mode on and off.
  await tab(gm, 'rules');
  await gm.check('#setDirectAttack');
  const on = await admin(srv);
  await nextState(on, (s) => s.settings.parts.attack === true);
  await gm.uncheck('#setDirectAttack');
  await nextState(on, (s) => s.settings.parts.attack === false);
  await gm.check('#setDirectAttack');
  await nextState(on, (s) => s.settings.parts.attack === true);

  const anna = await phone('Anna');
  const ben = await phone('Ben');
  await join(anna, 'Anna');
  await join(ben, 'Ben');
  await start(gm);
  await anna.waitForSelector('#gameScreen:not(.hidden)');
  assert.equal(await gm.isVisible('.adm-atk-row'), false, 'no open attacks, no list');
  await anna.click('#atkBtn');
  await anna.click('#atkSheet [data-atk-act="send"]'); // Ben is the only opponent, 1 damage
  const tileBadge = (name) => dash.evaluate((n) => {
    const tile = [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === n);
    const b = tile && tile.querySelector('.tile-chg');
    return b ? b.textContent.replace(/\s+/g, ' ').trim() : null;
  }, name);
  await anna.click('#atkOut [data-atk-act="withdraw"]');
  await gm.waitForSelector('.adm-atk-row', { state: 'detached' });
  await anna.click('#atkBtn');
  for (let i = 0; i < 6; i++) await anna.click('#atkSheet [data-atk="dmg"][data-d="1"]');
  for (let i = 0; i < 3; i++) await anna.click('#atkSheet [data-atk="cmd"][data-d="1"]');
  await anna.click('#atkSheet [data-atk-act="send"]');
  await gm.waitForSelector('.adm-atk-row');
  assert.match(await gm.textContent('#admAttacksTitle'), /^Open attacks \(1\)$/);
  assert.match((await gm.textContent('.adm-atk-row')).replace(/\s+/g, ' '), /Anna.*Ben.*7 Damage, 3 of it commander damage.*Ben: 40 → 33 life.*Commander damage from Anna: 0 → 3/);
  // Ben asks to cancel: the console says so, even while the game master types into a field.
  assert.equal(await gm.getAttribute('.adm-atk-to', 'aria-label'), 'attacks');
  await tab(gm, 'players');
  await gm.click('#adminPlayers [data-open] >> nth=0');
  await gm.focus('#adminPlayers [data-name]');
  await ben.click('#blkBox [data-blk-act="cancel"]');
  await gm.waitForSelector('.adm-atk-ask:text("Ben asks to cancel")');
  await gm.evaluate(() => document.activeElement.blur());
  await dash.waitForFunction(() => [...document.querySelectorAll('.tile-chg')].some((b) => b.querySelector('.atk-v')?.textContent === '7' && b.querySelector('.atk-av svg') && /Anna/.test(b.title)));
  assert.equal(await tileBadge('Anna'), null, 'the attacker has no badge');
  const geo = await dash.evaluate(() => {
    const tile = [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.tile-name').textContent === 'Ben');
    const r = (el) => { const g = document.createRange(); g.selectNodeContents(el); return g.getBoundingClientRect(); };
    const c = tile.querySelector('.tile-chg').getBoundingClientRect();
    const l = r(tile.querySelector('.life'));
    const tb = tile.getBoundingClientRect();
    return { hit: !(c.right <= l.left || l.right <= c.left || c.bottom <= l.top || l.bottom <= c.top), inside: c.right <= tb.right && c.left >= tb.left, name: tile.querySelector('.tile-name').getBoundingClientRect().width };
  });
  assert.equal(geo.hit, false, 'attack badge does not cover the life number');
  assert.ok(geo.inside && geo.name > 30);
  // Confirm and Withdraw are the same size.
  const bc = await gm.locator('.adm-atk-row [data-atk-gm="confirm"]').boundingBox();
  const bw = await gm.locator('.adm-atk-row [data-atk-gm="withdraw"]').boundingBox();
  assert.ok(Math.abs(bc.width - bw.width) < 1 && Math.abs(bc.height - bw.height) < 1, 'same size');
  assert.ok(bc.height < 50, 'the labels stay on one line');
  // On a narrow screen, in German: no label sticks out of its button.
  await gm.setViewportSize({ width: 360, height: 740 });
  await call(on, 'admin:settings', { language: 'de' });
  await gm.waitForSelector('.adm-atk-btns .btn:text("Schaden anwenden")');
  const fits = await gm.$$eval('.adm-atk-btns .btn', (bs) => bs.map((b) => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().right <= innerWidth));
  assert.deepEqual(fits, [true, true]);
  await call(on, 'admin:settings', { language: 'en' });
  await gm.setViewportSize({ width: 1300, height: 900 });
  // The GM confirms without a block: 7 life (commander damage takes life too), shown as the usual change badge.
  await gm.click('.adm-atk-row [data-atk-gm="confirm"]');
  await gm.waitForSelector('.adm-atk-row', { state: 'detached' });
  await dash.waitForFunction(() => [...document.querySelectorAll('.tile-chg')].some((b) => !b.classList.contains('tile-atk')));
  assert.equal(await ben.textContent('#gLife'), '33');
  // Another attack: withdrawn from the console, the badge goes away.
  await anna.click('#atkBtn');
  await anna.click('#atkSheet [data-atk-act="send"]');
  await gm.click('.adm-atk-row [data-atk-gm="withdraw"]');
  await gm.waitForSelector('.adm-atk-row', { state: 'detached' });
  await dash.waitForFunction(() => ![...document.querySelectorAll('.tile-atk')].length);
  assert.equal(await ben.textContent('#gLife'), '33');
}));

test('direct attack: the badge fits in 8 narrow tiles', { skip }, () => run(async () => {
  const dash = await page('dashboard', { viewport: { width: 1280, height: 720 } });
  const players = await joinPlayers(srv, 8);
  const gm = await admin(srv);
  await call(gm, 'admin:settings', { parts: { attack: true } });
  await call(gm, 'admin:start', {});
  await dash.goto(srv.url + '/dash');
  await dash.waitForSelector('.tile');
  await call(players[0].socket, 'player:attack', { to: players[1].id, dmg: 12, cmd: 5, slot: 1 });
  await call(players[2].socket, 'player:attack', { to: players[1].id, dmg: 3, cmd: 0, slot: 1 });
  await dash.waitForSelector('.tile-atk');
  const r = await dash.evaluate(() => {
    const rect = (el) => el.getBoundingClientRect();
    const tile = document.querySelector('.tile:has(.tile-atk)');
    const g = document.createRange(); g.selectNodeContents(tile.querySelector('.life'));
    const l = rect(g); const c = rect(tile.querySelector('.tile-atk')); const tb = rect(tile);
    const kids = [...tile.querySelectorAll('.tile-atk .atk-top, .tile-atk .atk-sub')].map((k) => k.scrollWidth <= k.clientWidth + 1 && rect(k).right <= c.right);
    return { hit: !(c.right <= l.left || l.right <= c.left || c.bottom <= l.top || l.bottom <= c.top), inside: c.right <= tb.right && c.left >= tb.left, name: rect(tile.querySelector('.tile-name')).width, kids, text: tile.querySelector('.tile-atk').innerText.replace(/\s+/g, ' ').trim() };
  });
  if (process.env.SHOTS) await dash.screenshot({ path: `${process.env.SHOTS}/badge-8.png` });
  assert.equal(r.hit, false);
  assert.ok(r.inside && r.name > 30);
  assert.ok(r.kids.every(Boolean), 'sword, count and amount are not cut: ' + r.text);
  assert.equal(r.text, '12 5 Cmd +1');
}));
