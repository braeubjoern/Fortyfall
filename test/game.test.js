// The rules of the game through the events of phones and console, straight at the core (core-host.js).
'use strict';

const { test, before } = require('node:test');
const VL = require('../public/common.js');
const assert = require('node:assert/strict');
const { call, nextState, admin, joinPlayers } = require('./helpers');
const { startCore } = require('./core-host');

let srv;
before(() => { srv = startCore(); });

// Fresh lobby with the default settings before each test that needs one.
async function reset(gm) {
  await call(gm, 'admin:resetAll');
  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:settings', { format: 'commander', cmdAffectsLife: true, startMode: 'auto', turnTimer: null, parts: { attack: false } });
}
const playerIn = (st, id) => st.players.find((p) => p.id === id);

test('start: random start player, life set to the format', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const ps = await joinPlayers(srv, 3);
  const notAdmin = await call(ps[0].socket, 'admin:start');
  assert.equal(notAdmin.error, 'err.noAdmin');
  await call(gm, 'admin:settings', { format: 'brawl' });
  await call(gm, 'admin:start');
  const st = await nextState(gm, (st) => st.phase === 'running');
  assert.ok(ps.some((p) => p.id === st.startPlayerId));
  assert.ok(st.players.every((p) => p.life === 25));
  const starts = new Set();
  for (let i = 0; i < 30; i++) {
    await call(gm, 'admin:rerollStart');
    starts.add(gm.last.startPlayerId);
  }
  assert.ok(starts.size > 1, 'start player is drawn at random');
});

test('life: only ±1 and ±5, only while the game runs', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a] = await joinPlayers(srv, 2);
  assert.equal((await call(a.socket, 'player:life', { delta: -1 })).error, 'err.notPossible', 'not in the lobby');
  await call(gm, 'admin:start');
  for (const delta of [-5, -1, 1, 5, -5, -5]) assert.deepEqual(await call(a.socket, 'player:life', { delta }), { ok: true });
  for (const delta of [2, -10, 'x', null, 1e9]) assert.equal((await call(a.socket, 'player:life', { delta })).error, 'err.notPossible');
  assert.equal(playerIn(await nextState(gm, (st) => playerIn(st, a.id).life === 30), a.id).life, 30);
});

test('commander damage: per opponent, costs life, 21 eliminates', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  for (let i = 0; i < 3; i++) await call(a.socket, 'player:cmd', { fromId: b.id, delta: 1 });
  await call(a.socket, 'player:cmd', { fromId: a.id, delta: 1 }); // own commander: ignored
  let st = await nextState(gm, (st) => VL.cmdValue(playerIn(st, a.id), b.id) === 3);
  assert.equal(playerIn(st, a.id).life, 37);
  assert.equal(VL.cmdValue(playerIn(st, a.id), a.id), 0);
  await call(a.socket, 'player:cmd', { fromId: b.id, delta: -1 });
  st = await nextState(gm, (st) => VL.cmdValue(playerIn(st, a.id), b.id) === 2);
  assert.equal(playerIn(st, a.id).life, 38, 'counting down gives life back');
  for (let i = 0; i < 3; i++) await call(a.socket, 'player:cmd', { fromId: b.id, delta: -1 });
  st = await nextState(gm, (st) => !(b.id in playerIn(st, a.id).cmd));
  assert.equal(playerIn(st, a.id).life, 40, 'not below 0');

  await call(gm, 'admin:cmd', { id: a.id, fromId: b.id, delta: 21 });
  st = await nextState(gm, (st) => VL.cmdValue(playerIn(st, a.id), b.id) === 21);
  const { isDead, winner } = require('../public/common.js');
  assert.ok(isDead(playerIn(st, a.id), st));
  assert.equal(winner(st).players[0].id, b.id);

  await call(gm, 'admin:settings', { cmdAffectsLife: false });
  await call(gm, 'admin:cmd', { id: b.id, fromId: a.id, delta: 4 });
  st = await nextState(gm, (st) => VL.cmdValue(playerIn(st, b.id), a.id) === 4);
  assert.equal(playerIn(st, b.id).life, 40, 'switched off: life stays');
});

test('two commanders: second slot only with partner, switching off returns its damage', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  await call(a.socket, 'player:cmd', { fromId: b.id, delta: 1, slot: 2 });
  let st = await nextState(gm, (st) => st.phase === 'running');
  assert.equal(VL.cmdValue(playerIn(st, a.id), b.id, 2), 0, 'no second commander yet');
  await call(b.socket, 'player:partner', { on: true });
  await call(a.socket, 'player:cmd', { fromId: b.id, delta: 1, slot: 2 });
  await call(a.socket, 'player:cmd', { fromId: b.id, delta: 1, slot: 2 });
  await call(a.socket, 'player:cmd', { fromId: b.id, delta: 1 });
  st = await nextState(gm, (st) => VL.cmdValue(playerIn(st, a.id), b.id, 2) === 2 && VL.cmdValue(playerIn(st, a.id), b.id) === 1);
  assert.deepEqual(playerIn(st, a.id).cmd[b.id], [1, 2], 'one entry per opponent, one value per commander');
  assert.equal(playerIn(st, a.id).life, 37);
  await call(b.socket, 'player:partner', { on: false });
  st = await nextState(gm, (st) => !playerIn(st, b.id).partner);
  assert.equal(VL.cmdValue(playerIn(st, a.id), b.id, 2), 0);
  assert.equal(playerIn(st, a.id).life, 39);
});

test('poison: ±1 while running, 0–99, in the public state', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a] = await joinPlayers(srv, 2);
  assert.deepEqual(await call(a.socket, 'player:poison', { delta: 1 }), { error: 'err.notPossible' }, 'not in the lobby');
  await call(gm, 'admin:start');
  for (let i = 0; i < 3; i++) await call(a.socket, 'player:poison', { delta: 1 });
  assert.deepEqual(await call(a.socket, 'player:poison', { delta: 5 }), { error: 'err.notPossible' });
  let st = await nextState(gm, (st) => playerIn(st, a.id).poison === 3);
  assert.equal(playerIn(st, a.id).life, 40);
  for (let i = 0; i < 4; i++) await call(a.socket, 'player:poison', { delta: -1 });
  st = await nextState(gm, (st) => playerIn(st, a.id).poison === 0);
  assert.equal(playerIn(st, a.id).poison, 0, 'not below 0');
});

test('commander tax: ±2, second slot only with two commanders, no effect on life', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  await call(a.socket, 'player:tax', { slot: 1, delta: 2 });
  await call(a.socket, 'player:tax', { slot: 1, delta: 2 });
  assert.deepEqual(await call(a.socket, 'player:tax', { slot: 1, delta: 1 }), { error: 'err.notPossible' });
  await call(a.socket, 'player:tax', { slot: 2, delta: 2 }); // one commander: ignored
  let st = await nextState(gm, (st) => playerIn(st, a.id).tax[0] === 4);
  assert.deepEqual(playerIn(st, a.id).tax, [4, 0]);
  assert.equal(playerIn(st, a.id).life, 40);
  await call(a.socket, 'player:partner', { on: true });
  await call(a.socket, 'player:tax', { slot: 2, delta: 2 });
  st = await nextState(gm, (st) => playerIn(st, a.id).tax[1] === 2);
  await call(a.socket, 'player:partner', { on: false });
  st = await nextState(gm, (st) => !playerIn(st, a.id).partner);
  assert.deepEqual(playerIn(st, a.id).tax, [4, 0], 'one commander again: the second tax is dropped');
});

test('custom counters: up to three, names checked, values 0–999, kept on a new game', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a] = await joinPlayers(srv, 2);
  assert.deepEqual(await call(a.socket, 'player:counterAdd', { name: 'Energy' }), { ok: true }, 'also in the lobby');
  assert.deepEqual(await call(a.socket, 'player:counterAdd', { name: '   ' }), { error: 'err.counterName' });
  assert.deepEqual(await call(a.socket, 'player:counterAdd', { name: 'x'.repeat(17) }), { error: 'err.counterName' });
  assert.deepEqual(await call(a.socket, 'player:counterAdd', { name: 42 }), { error: 'err.counterName' });
  await call(a.socket, 'player:counterAdd', { name: '  Experience ' });
  await call(a.socket, 'player:counterAdd', { name: 'Rad' });
  assert.deepEqual(await call(a.socket, 'player:counterAdd', { name: 'Fourth' }), { error: 'err.counterMax' });
  let st = await nextState(gm, (st) => playerIn(st, a.id).counters.length === 3);
  const [energy, exp] = playerIn(st, a.id).counters;
  assert.equal(exp.name, 'Experience');
  assert.equal(energy.value, 0);
  assert.deepEqual(await call(a.socket, 'player:counter', { id: energy.id, delta: 1 }), { error: 'err.notPossible' }, 'values only in the game');
  await call(gm, 'admin:start');
  await call(a.socket, 'player:counter', { id: energy.id, delta: 1 });
  await call(a.socket, 'player:counter', { id: energy.id, delta: 1 });
  await call(a.socket, 'player:counter', { id: exp.id, delta: -1 });
  st = await nextState(gm, (st) => playerIn(st, a.id).counters[0].value === 2);
  assert.equal(playerIn(st, a.id).counters[1].value, 0, 'not below 0');
  await call(a.socket, 'player:poison', { delta: 1 });
  await call(a.socket, 'player:tax', { slot: 1, delta: 2 });
  await call(a.socket, 'player:counterRemove', { id: exp.id });
  st = await nextState(gm, (st) => playerIn(st, a.id).counters.length === 2 && playerIn(st, a.id).poison === 1);
  await call(gm, 'admin:restart');
  st = await nextState(gm, (st) => playerIn(st, a.id).poison === 0);
  const pa = playerIn(st, a.id);
  assert.deepEqual(pa.tax, [0, 0]);
  assert.deepEqual(pa.counters.map((c) => [c.name, c.value]), [['Energy', 0], ['Rad', 0]], 'names kept, values reset');
});

test('game master corrects poison, tax and counters', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a] = await joinPlayers(srv, 2);
  await call(a.socket, 'player:counterAdd', { name: 'Energy' });
  await call(gm, 'admin:start');
  let st = await nextState(gm, (st) => st.phase === 'running');
  const cid = playerIn(st, a.id).counters[0].id;
  assert.deepEqual(await call(gm, 'admin:poison', { id: a.id, delta: 10 }), { ok: true });
  await call(gm, 'admin:tax', { id: a.id, slot: 1, delta: 6 });
  await call(gm, 'admin:counter', { id: a.id, counterId: cid, delta: 4 });
  st = await nextState(gm, (st) => playerIn(st, a.id).counters[0].value === 4);
  assert.equal(playerIn(st, a.id).poison, 10);
  assert.deepEqual(playerIn(st, a.id).tax, [6, 0]);
  assert.ok(VL.isDead(playerIn(st, a.id), st), '10 poison eliminates');
});

test('markers: take, pass on, give back', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  assert.deepEqual(await call(a.socket, 'player:marker', { kind: 'monarch', on: true }), { error: 'err.notPossible' }, 'not in the lobby');
  await call(gm, 'admin:start');
  let st = await nextState(gm, (st) => st.phase === 'running');
  assert.deepEqual(st.markers, { monarch: null, initiative: null });
  assert.deepEqual(await call(a.socket, 'player:marker', { kind: 'monarch', on: true }), { ok: true });
  st = await nextState(gm, (st) => st.markers.monarch === a.id);
  await call(b.socket, 'player:marker', { kind: 'monarch', on: true });
  st = await nextState(gm, (st) => st.markers.monarch === b.id);
  await call(b.socket, 'player:marker', { kind: 'initiative', on: true });
  st = await nextState(gm, (st) => st.markers.initiative === b.id);
  assert.equal(st.markers.monarch, b.id, 'the two markers are independent');
  await call(a.socket, 'player:marker', { kind: 'monarch', on: false });
  assert.deepEqual(await call(a.socket, 'player:marker', { kind: 'bogus', on: true }), { error: 'err.notPossible' });
  await call(b.socket, 'player:marker', { kind: 'monarch', on: false });
  st = await nextState(gm, (st) => st.markers.monarch === null);
  assert.equal(st.markers.initiative, b.id);
  // the game master sets and clears
  assert.deepEqual(await call(gm, 'admin:marker', { kind: 'monarch', id: a.id }), { ok: true });
  st = await nextState(gm, (st) => st.markers.monarch === a.id);
  assert.deepEqual(await call(gm, 'admin:marker', { kind: 'monarch', id: 'nobody' }), { error: 'err.playerNotFound' });
  assert.deepEqual(await call(gm, 'admin:marker', { kind: 'bogus', id: a.id }), { error: 'err.notPossible' });
  await call(gm, 'admin:marker', { kind: 'monarch', id: null });
  await nextState(gm, (st) => st.markers.monarch === null);
});

test('markers: cleared on a new game and when the holder leaves', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 3);
  await call(gm, 'admin:start');
  await nextState(gm, (st) => st.phase === 'running');
  await call(a.socket, 'player:marker', { kind: 'monarch', on: true });
  await call(b.socket, 'player:marker', { kind: 'initiative', on: true });
  await nextState(gm, (st) => st.markers.monarch === a.id && st.markers.initiative === b.id);
  await call(gm, 'admin:kick', { id: a.id });
  let st = await nextState(gm, (st) => !playerIn(st, a.id));
  assert.deepEqual(st.markers, { monarch: null, initiative: b.id }, 'only the leaver\'s marker goes');
  await call(gm, 'admin:restart');
  st = await nextState(gm, (st) => st.markers.initiative === null);
  assert.equal(st.markers.monarch, null);
  await call(b.socket, 'player:marker', { kind: 'monarch', on: true });
  await nextState(gm, (st) => st.markers.monarch === b.id);
  await call(gm, 'admin:toLobby');
  await nextState(gm, (st) => st.phase === 'lobby' && st.markers.monarch === null);
});

test('markers: a player who conceded cannot take one, a living player can', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  await nextState(gm, (st) => st.phase === 'running');
  await call(a.socket, 'player:concede', { on: true });
  await nextState(gm, (st) => playerIn(st, a.id).conceded);
  assert.deepEqual(await call(a.socket, 'player:marker', { kind: 'monarch', on: true }), { error: 'err.notPossible' }, 'conceded');
  assert.deepEqual(await call(a.socket, 'player:marker', { kind: 'initiative', on: true }), { error: 'err.notPossible' }, 'conceded');
  assert.deepEqual(await call(b.socket, 'player:marker', { kind: 'monarch', on: true }), { ok: true }, 'alive');
  const st = await nextState(gm, (st) => st.markers.monarch === b.id);
  assert.equal(st.markers.initiative, null);
});

test('concede: who gave up cannot count life, taking it back and the console can', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b, c] = await joinPlayers(srv, 3);
  await call(gm, 'admin:start');
  await nextState(gm, (st) => st.phase === 'running');
  assert.deepEqual(await call(a.socket, 'player:concede', { on: true }), { ok: true });
  await nextState(gm, (st) => playerIn(st, a.id).conceded);
  assert.deepEqual(await call(a.socket, 'player:life', { delta: 1 }), { error: 'err.notPossible' });
  assert.deepEqual(await call(a.socket, 'player:life', { delta: -5 }), { error: 'err.notPossible' });
  assert.equal(playerIn(gm.last, a.id).life, 40, 'life unchanged');
  assert.deepEqual(await call(gm, 'admin:life', { id: a.id, delta: -3 }), { ok: true }, 'the console can still correct everybody');
  assert.equal(playerIn(await nextState(gm, (st) => playerIn(st, a.id).life === 37), a.id).life, 37);
  assert.deepEqual(await call(a.socket, 'player:concede', { on: false }), { ok: true });
  await nextState(gm, (st) => !playerIn(st, a.id).conceded);
  assert.deepEqual(await call(a.socket, 'player:life', { delta: 1 }), { ok: true }, 'back in the game');
  assert.equal(playerIn(await nextState(gm, (st) => playerIn(st, a.id).life === 38), a.id).life, 38);
});

test('concede: with shared life the team mate of a player who gave up cannot count life either', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b, c, d] = await joinPlayers(srv, 4);
  for (const [p, team] of [[a, 1], [b, 1], [c, 2], [d, 2]]) await call(gm, 'admin:team', { id: p.id, team });
  await call(gm, 'admin:settings', { sharedLife: true });
  await call(gm, 'admin:start');
  await nextState(gm, (st) => st.phase === 'running');
  assert.deepEqual(await call(a.socket, 'player:concede', { on: true }), { ok: true });
  await nextState(gm, (st) => playerIn(st, a.id).conceded);
  assert.deepEqual(await call(b.socket, 'player:life', { delta: -1 }), { error: 'err.notPossible' }, 'team mate');
  assert.deepEqual(await call(a.socket, 'player:life', { delta: -1 }), { error: 'err.notPossible' });
  assert.equal(playerIn(gm.last, b.id).life, 40, 'team life unchanged');
  assert.deepEqual(await call(c.socket, 'player:life', { delta: -1 }), { ok: true }, 'the other team can');
  assert.deepEqual(await call(a.socket, 'player:concede', { on: false }), { ok: true });
  await nextState(gm, (st) => !playerIn(st, a.id).conceded);
  assert.deepEqual(await call(b.socket, 'player:life', { delta: 1 }), { ok: true }, 'back in the game');
  assert.equal(playerIn(await nextState(gm, (st) => playerIn(st, b.id).life === 41), b.id).life, 41);
});

test('out by life or commander damage: correcting the own life is still allowed', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b, c] = await joinPlayers(srv, 3);
  await call(gm, 'admin:start');
  await nextState(gm, (st) => st.phase === 'running');
  for (let i = 0; i < 8; i++) await call(a.socket, 'player:life', { delta: -5 });
  let st = await nextState(gm, (st) => playerIn(st, a.id).life === 0);
  assert.equal(VL.isDead(playerIn(st, a.id), st), true, 'out by 0 life');
  assert.equal(VL.winner(st), null);
  assert.deepEqual(await call(a.socket, 'player:life', { delta: 1 }), { ok: true });
  assert.equal(playerIn(await nextState(gm, (st) => playerIn(st, a.id).life === 1), a.id).life, 1);
  await call(gm, 'admin:cmd', { id: b.id, fromId: a.id, delta: 21 });
  st = await nextState(gm, (st) => VL.cmdValue(playerIn(st, b.id), a.id) === 21);
  assert.equal(VL.isDead(playerIn(st, b.id), st), true, 'out by commander damage');
  assert.deepEqual(await call(b.socket, 'player:life', { delta: 5 }), { ok: true });
  assert.equal(playerIn(await nextState(gm, (st) => playerIn(st, b.id).life === 24), b.id).life, 24);
});

test('changes: taps merge within 3 seconds, the console is marked', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  let st = await nextState(gm, (st) => st.phase === 'running');
  assert.deepEqual(st.recent, [], 'a new game starts without changes');
  for (let i = 0; i < 5; i++) await call(a.socket, 'player:life', { delta: -1 });
  st = await nextState(gm, (st) => playerIn(st, a.id).life === 35);
  assert.equal(st.recent.length, 1, 'five taps are one entry');
  assert.deepEqual(
    (({ pid, kind, delta, by }) => ({ pid, kind, delta, by }))(st.recent[0]),
    { pid: a.id, kind: 'life', delta: -5, by: a.id },
  );
  assert.ok(st.recent[0].id && st.recent[0].at, 'entries carry id and time');
  await call(gm, 'admin:life', { id: a.id, delta: -3 });
  st = await nextState(gm, (st) => st.recent.length === 2);
  assert.deepEqual(
    (({ pid, kind, delta, by }) => ({ pid, kind, delta, by }))(st.recent[1]),
    { pid: a.id, kind: 'life', delta: -3, by: 'gm' },
  );
  // Every kind is recorded; a clamped no-op is not.
  await call(a.socket, 'player:cmd', { fromId: b.id, delta: 1 });
  await call(a.socket, 'player:poison', { delta: 1 });
  await call(a.socket, 'player:poison', { delta: -1 }); // back to 0: the entry sums to nothing
  await call(a.socket, 'player:poison', { delta: -1 }); // already 0: nothing to record
  await call(a.socket, 'player:tax', { delta: 2 });
  await call(a.socket, 'player:counterAdd', { name: 'Energy' });
  st = await nextState(gm, (st) => playerIn(st, a.id).counters.length === 1);
  const ctrId = playerIn(st, a.id).counters[0].id;
  await call(a.socket, 'player:counter', { id: ctrId, delta: 1 });
  st = await nextState(gm, (st) => playerIn(st, a.id).counters[0].value === 1);
  assert.deepEqual(
    st.recent.slice(2).map(({ kind, delta, from, slot, ctrId: c }) => ({ kind, delta, from, slot, ctrId: c })),
    [
      { kind: 'cmd', delta: 1, from: b.id, slot: 1, ctrId: undefined },
      { kind: 'tax', delta: 2, from: undefined, slot: 1, ctrId: undefined },
      { kind: 'ctr', delta: 1, from: undefined, slot: undefined, ctrId },
    ],
  );
  // The console setting a value is recorded as the difference.
  await call(gm, 'admin:life', { id: b.id, value: 30 });
  st = await nextState(gm, (st) => playerIn(st, b.id).life === 30);
  assert.deepEqual((({ pid, delta, by }) => ({ pid, delta, by }))(st.recent.at(-1)), { pid: b.id, delta: -10, by: 'gm' });
  // Nothing that can still be undone is dropped (alternating actors, so nothing merges); limits: test/rules.test.js.
  for (let i = 0; i < 12; i++) {
    await call(gm, 'admin:poison', { id: b.id, delta: 1 });
    await call(b.socket, 'player:poison', { delta: 1 });
  }
  st = await nextState(gm, (st) => playerIn(st, b.id).poison === 24);
  assert.equal(st.recent.length, 30);
  await call(gm, 'admin:toLobby');
  st = await nextState(gm, (st) => st.phase === 'lobby');
  assert.deepEqual(st.recent, [], 'back to the lobby clears the changes');
});

test('undo: reverts the player\'s own last change only', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  assert.deepEqual(await call(a.socket, 'player:undo'), { error: 'err.nothingToUndo' });
  for (let i = 0; i < 5; i++) await call(a.socket, 'player:life', { delta: -1 });
  await call(gm, 'admin:life', { id: a.id, delta: -3 });
  await call(b.socket, 'player:life', { delta: -1 });
  let st = await nextState(gm, (st) => playerIn(st, a.id).life === 32 && playerIn(st, b.id).life === 39);
  assert.deepEqual(await call(a.socket, 'player:undo'), { error: 'err.nothingToUndo' }, 'the console changed this player after: no undo');
  assert.deepEqual(await call(a.socket, 'player:undo'), { error: 'err.nothingToUndo' }, 'no falling back to an older change');
  st = await nextState(gm, (st) => playerIn(st, a.id).life === 32);
  assert.equal(playerIn(st, b.id).life, 39, 'other players stay');
  assert.deepEqual(st.recent.map((e) => e.by), [a.id, 'gm', b.id], 'nothing is taken back or removed');
  assert.deepEqual(await call(b.socket, 'player:undo'), { ok: true }, 'the other player can undo their own change');
  st = await nextState(gm, (st) => playerIn(st, b.id).life === 40);
  assert.equal(playerIn(st, a.id).life, 32);
  assert.deepEqual(st.recent.map((e) => e.by), [a.id, 'gm'], 'the undone entry is removed, the undo records nothing');
  assert.deepEqual(await call(a.socket, 'player:undo'), { error: 'err.nothingToUndo' }, 'the console\'s change is not the player\'s, and the blocked one stays blocked');
  // The console lowering the player's poison after their taps blocks undoing those taps too.
  await call(a.socket, 'player:poison', { delta: 1 });
  await call(a.socket, 'player:poison', { delta: 1 });
  await call(gm, 'admin:poison', { id: a.id, delta: -1 });
  st = await nextState(gm, (st) => playerIn(st, a.id).poison === 1);
  assert.deepEqual(await call(a.socket, 'player:undo'), { error: 'err.nothingToUndo' });
  assert.equal(playerIn(gm.last, a.id).poison, 1);
});

test('changes: interleaved taps of two players still merge per player', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  for (let i = 0; i < 3; i++) {
    await call(a.socket, 'player:life', { delta: -1 });
    await call(b.socket, 'player:life', { delta: -1 });
  }
  let st = await nextState(gm, (st) => playerIn(st, a.id).life === 37 && playerIn(st, b.id).life === 37);
  assert.deepEqual(
    st.recent.map(({ pid, delta, by }) => ({ pid, delta, by })),
    [{ pid: a.id, delta: -3, by: a.id }, { pid: b.id, delta: -3, by: b.id }],
    'one entry per player, in time order',
  );
  assert.deepEqual(await call(a.socket, 'player:undo'), { ok: true });
  st = await nextState(gm, (st) => playerIn(st, a.id).life === 40);
  assert.equal(playerIn(st, b.id).life, 37, 'the other player stays');
  // The console changing the same player in between splits the taps: undo never skips it.
  await call(a.socket, 'player:life', { delta: -1 });
  await call(gm, 'admin:life', { id: a.id, delta: -1 });
  await call(a.socket, 'player:life', { delta: -1 });
  st = await nextState(gm, (st) => playerIn(st, a.id).life === 37);
  assert.deepEqual(
    st.recent.filter((e) => e.pid === a.id).map(({ delta, by }) => ({ delta, by })),
    [{ delta: -1, by: a.id }, { delta: -1, by: 'gm' }, { delta: -1, by: a.id }],
  );
});

test('undo: commander damage gives life back once', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  for (let i = 0; i < 3; i++) await call(a.socket, 'player:cmd', { fromId: b.id, delta: 1 });
  let st = await nextState(gm, (st) => VL.cmdValue(playerIn(st, a.id), b.id) === 3);
  assert.equal(playerIn(st, a.id).life, 37);
  assert.equal(st.recent.length, 1, 'the life change is part of the commander damage entry');
  assert.deepEqual(await call(a.socket, 'player:undo'), { ok: true });
  st = await nextState(gm, (st) => !(b.id in playerIn(st, a.id).cmd));
  assert.equal(playerIn(st, a.id).life, 40);
  assert.deepEqual(st.recent, []);

  await call(gm, 'admin:settings', { cmdAffectsLife: false });
  for (let i = 0; i < 3; i++) await call(a.socket, 'player:cmd', { fromId: b.id, delta: 1 });
  st = await nextState(gm, (st) => VL.cmdValue(playerIn(st, a.id), b.id) === 3);
  assert.equal(playerIn(st, a.id).life, 40);
  assert.deepEqual(await call(a.socket, 'player:undo'), { ok: true });
  st = await nextState(gm, (st) => !(b.id in playerIn(st, a.id).cmd));
  assert.equal(playerIn(st, a.id).life, 40, 'switched off: life stays');

  // Damage dealt while the rule was off does not give life back after it was switched on.
  await call(a.socket, 'player:cmd', { fromId: b.id, delta: 1 });
  await nextState(gm, (st) => VL.cmdValue(playerIn(st, a.id), b.id) === 1);
  await call(gm, 'admin:settings', { cmdAffectsLife: true });
  await nextState(gm, (st) => st.settings.cmdAffectsLife);
  assert.deepEqual(await call(a.socket, 'player:undo'), { ok: true });
  st = await nextState(gm, (st) => !(b.id in playerIn(st, a.id).cmd));
  assert.equal(playerIn(st, a.id).life, 40, 'life follows what the damage did');
});

test('undo: not after 10 seconds', () => {
  // In this process, with its own empty state and a clock the test sets.
  const os = require('os');
  const path = require('path');
  process.env.STATE_FILE = path.join(require('fs').mkdtempSync(path.join(os.tmpdir(), 'fortyfall-recent-')), 'state.json');
  const { store } = require('../server/state');
  const game = require('../server/core/game');
  const recent = require('../server/core/recent');
  let now = 1_000_000;
  recent.now = () => now;
  store.state.phase = 'running';
  store.state.players.push({ id: 'a', life: 40, cmd: {}, poison: 0, tax: [0, 0], counters: [] });
  const a = store.state.players[0];
  game.addLife(a, -1, 'a');
  now += 3000;
  game.addLife(a, -1, 'a');
  assert.equal(store.state.recent.length, 1, 'still within 3 seconds of the last tap');
  now += 3001;
  game.addLife(a, -1, 'a');
  assert.equal(store.state.recent.length, 2, 'a pause over 3 seconds starts a new entry');
  now += 10000;
  assert.equal(recent.undo('a'), true, 'exactly 10 seconds: still accepted');
  assert.equal(a.life, 38);
  now += 1;
  assert.equal(recent.undo('a'), false, 'older than 10 seconds');
  assert.equal(a.life, 38);
});

test('Two-Headed Giant: team mates share one life total, one loss loses the team', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b, c, d] = await joinPlayers(srv, 4);
  for (const [p, team] of [[a, 1], [b, 1], [c, 2], [d, 2]]) await call(gm, 'admin:team', { id: p.id, team });
  await call(gm, 'admin:settings', { format: 'thg' });
  let st = await nextState(gm, (st) => st.settings.format === 'thg');
  assert.equal(st.settings.sharedLife, true);
  assert.equal(st.settings.startingLife, 30);
  await call(gm, 'admin:settings', { parts: { cmd: true } }); // off in this format
  await call(gm, 'admin:start');
  await call(a.socket, 'player:life', { delta: -5 });
  st = await nextState(gm, (st) => playerIn(st, a.id).life === 25);
  assert.equal(playerIn(st, b.id).life, 25, 'team mate loses the same life');
  assert.equal(playerIn(st, c.id).life, 30, 'other team unchanged');

  await call(c.socket, 'player:cmd', { fromId: a.id, delta: 1 });
  st = await nextState(gm, (st) => VL.cmdValue(playerIn(st, c.id), a.id) === 1);
  assert.deepEqual([playerIn(st, c.id).life, playerIn(st, d.id).life], [29, 29], 'commander damage costs the team life');

  await call(gm, 'admin:life', { id: d.id, value: 12 });
  st = await nextState(gm, (st) => playerIn(st, d.id).life === 12);
  assert.equal(playerIn(st, c.id).life, 12, 'setting life sets the team');

  // 21 commander damage to one player: the whole team is out, the other team wins.
  await call(gm, 'admin:cmd', { id: c.id, fromId: a.id, delta: 20 });
  st = await nextState(gm, (st) => VL.cmdValue(playerIn(st, c.id), a.id) === 21);
  const { isDead, winner } = require('../public/common.js');
  assert.ok(isDead(playerIn(st, d.id), st), 'team mate is out too');
  assert.deepEqual(winner(st).players.map((p) => p.id).sort(), [a.id, b.id].sort());

  // Switching the mode by hand makes the preset custom; a normal preset turns it off.
  await call(gm, 'admin:settings', { sharedLife: false });
  st = await nextState(gm, (st) => st.settings.sharedLife === false);
  assert.equal(st.settings.format, 'custom');
  await call(gm, 'admin:settings', { format: 'thgcmd' });
  st = await nextState(gm, (st) => st.settings.format === 'thgcmd');
  assert.deepEqual([st.settings.sharedLife, st.settings.startingLife], [true, 60]);
  await call(gm, 'admin:settings', { format: 'commander' });
  st = await nextState(gm, (st) => st.settings.format === 'commander');
  assert.equal(st.settings.sharedLife, false);
});

test('settings: the automatic draw of the starting player can be turned off', async () => {
  const gm = await admin(srv);
  await reset(gm);
  assert.equal(gm.last.settings.startMode, 'auto');
  await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  let st = await nextState(gm, (st) => st.phase === 'running');
  assert.ok(st.startPlayerId, 'drawn by default');

  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:settings', { startMode: 'manual', turnTimer: 0 });
  await call(gm, 'admin:start');
  st = await nextState(gm, (st) => st.phase === 'running' && st.settings.startMode === 'manual');
  assert.equal(st.startPlayerId, null, 'no starting player');
  assert.equal(st.turn.status, 'off', 'turns wait for the draw');
  assert.equal((await call(gm, 'admin:turn', { action: 'fixOrder' })).error !== undefined, true);

  await call(gm, 'admin:rerollStart');
  st = await nextState(gm, (st) => !!st.startPlayerId);
  assert.notEqual(st.turn.status, 'off', 'turns begin after the draw');
  await reset(gm);
});

test('settings: players per phone is no longer a console setting', async () => {
  const gm = await admin(srv);
  await call(gm, 'admin:settings', { seatsPerDevice: 3, animations: true });
  const st = await nextState(gm, (st) => st.settings.animations === true);
  assert.equal(st.settings.seatsPerDevice, undefined);
});

test('start: without turn tracking (turnTimer null) everybody gets a seat', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const ps = await joinPlayers(srv, 3);
  await call(gm, 'admin:start');
  const st = await nextState(gm, (st) => st.phase === 'running' && st.table.seats.every((x) => x.pid));
  assert.equal(st.settings.turnTimer, null);
  assert.equal(st.turn.status, 'off', 'turns are not tracked');
  assert.deepEqual(VL.seatOrder(st.table).map((x) => x.pid), ps.map((p) => p.id), 'clockwise in the order they joined');
});

test('start: with turns without a time limit (turnTimer 0) everybody gets a seat and goes straight to confirmation', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const ps = await joinPlayers(srv, 3);
  await call(gm, 'admin:settings', { turnTimer: 0 });
  await call(gm, 'admin:start');
  const st = await nextState(gm, (st) => st.phase === 'running' && st.turn.status === 'confirm');
  assert.deepEqual(VL.seatOrder(st.table).map((x) => x.pid), ps.map((p) => p.id), 'clockwise in the order they joined');
  assert.equal(st.turn.order[0], st.startPlayerId);
  assert.deepEqual([...st.turn.order].sort(), ps.map((p) => p.id).sort());
});

test('start: with a turn timer of 60 seconds the seats stay empty', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await joinPlayers(srv, 3);
  await call(gm, 'admin:settings', { turnTimer: 60 });
  await call(gm, 'admin:start');
  const st = await nextState(gm, (st) => st.phase === 'running' && st.turn.status === 'seating');
  assert.equal(st.table.seats.length, 3);
  assert.ok(st.table.seats.every((x) => !x.pid), 'the game master seats the players');
});

test('start: without a turn timer a seat given by hand stays and the rest are filled', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const ps = await joinPlayers(srv, 3);
  let st = await nextState(gm, (st) => st.players.length === 3 && st.table.seats.length === 3);
  const seat = VL.seatOrder(st.table)[0].index; // first clockwise: autofill alone would seat the first joiner there
  assert.deepEqual(await call(gm, 'admin:seat', { seat, pid: ps[2].id }), { ok: true });
  st = await nextState(gm, (st) => st.table.seats[seat].pid === ps[2].id);
  await call(gm, 'admin:start');
  st = await nextState(gm, (st) => st.phase === 'running' && st.table.seats.every((x) => x.pid));
  assert.equal(st.table.seats[seat].pid, ps[2].id, 'the seat given by hand stays');
  assert.deepEqual(VL.seatOrder(st.table).map((x) => x.pid), [ps[2].id, ps[0].id, ps[1].id], 'the empty seats get the others clockwise in join order');
});

test('turns: seat everyone, confirm the order, end turns in order', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const ps = await joinPlayers(srv, 3);
  await call(gm, 'admin:settings', { turnTimer: 0 });
  await call(gm, 'admin:start');
  await call(gm, 'admin:table', { action: 'autofill' });
  assert.deepEqual(await call(gm, 'admin:turn', { action: 'fixOrder' }), { ok: true });
  let st = await nextState(gm, (st) => st.turn.status === 'confirm');
  assert.equal(st.turn.order[0], st.startPlayerId);
  const byId = Object.fromEntries(ps.map((p) => [p.id, p.socket]));
  for (const id of st.turn.order) assert.deepEqual(await call(byId[id], 'player:confirmOrder', { ok: true }), { ok: true });
  st = await nextState(gm, (st) => st.turn.status === 'running');
  const order = st.turn.order;
  assert.equal((await call(byId[order[1]], 'player:endTurn')).error, 'err.notYourTurn');
  assert.deepEqual(await call(byId[order[0]], 'player:endTurn'), { ok: true });
  await nextState(gm, (st) => st.turn.active === 1);
  assert.deepEqual(await call(byId[order[1]], 'player:endTurn'), { ok: true });
  assert.deepEqual(await call(byId[order[2]], 'player:endTurn'), { ok: true });
  st = await nextState(gm, (st) => st.turn.active === 0);
  assert.equal(st.turn.number, 2, 'a full round counts as one');
});

test('turns: the active player pauses the timer for the combat phase', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const ps = await joinPlayers(srv, 2);
  await call(gm, 'admin:settings', { turnTimer: 0 });
  await call(gm, 'admin:start');
  await call(gm, 'admin:table', { action: 'autofill' });
  await call(gm, 'admin:turn', { action: 'fixOrder' });
  let st = await nextState(gm, (st) => st.turn.status === 'confirm');
  const byId = Object.fromEntries(ps.map((p) => [p.id, p.socket]));
  for (const id of st.turn.order) await call(byId[id], 'player:confirmOrder', { ok: true });
  st = await nextState(gm, (st) => st.turn.status === 'running');
  const [first, second] = st.turn.order.map((id) => byId[id]);
  assert.equal((await call(first, 'player:combat', { on: true })).error, 'err.noTimer');

  await call(gm, 'admin:settings', { turnTimer: 120 });
  st = await nextState(gm, (st) => st.settings.turnTimer === 120);
  assert.equal((await call(second, 'player:combat', { on: true })).error, 'err.notYourTurn');
  assert.deepEqual(await call(first, 'player:combat', { on: true }), { ok: true });
  st = await nextState(gm, (st) => st.turn.combatAt > 0);
  const started = st.turn.startedAt;
  await new Promise((r) => setTimeout(r, 120));
  const pausedLeft = VL.turnLeft(st, Date.now());
  assert.equal(pausedLeft, VL.turnLeft(st, st.turn.combatAt), 'the clock stands still while paused');
  assert.deepEqual(await call(first, 'player:combat', { on: false }), { ok: true });
  st = await nextState(gm, (st) => st.turn.combatAt === 0);
  assert.ok(st.turn.startedAt - started >= 100, 'the paused time is added back');

  await call(gm, 'admin:turn', { action: 'combat' });
  st = await nextState(gm, (st) => st.turn.combatAt > 0);
  await call(first, 'player:endTurn');
  st = await nextState(gm, (st) => st.turn.active === 1);
  assert.equal(st.turn.combatAt, 0, 'a new turn starts without combat');
  await call(second, 'player:combat', { on: true });
  await nextState(gm, (st) => st.turn.combatAt > 0);
  await call(gm, 'admin:settings', { turnTimer: null });
  st = await nextState(gm, (st) => st.settings.turnTimer === null);
  assert.equal(st.turn.combatAt, 0, 'switching the timer off ends combat');
});

test('undo: a change to an own counter that was removed since is not undone', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  assert.deepEqual(await call(a.socket, 'player:counterAdd', { name: 'Energy' }), { ok: true });
  let st = await nextState(gm, (st) => playerIn(st, a.id).counters.length === 1);
  const id = playerIn(st, a.id).counters[0].id;
  await call(a.socket, 'player:counter', { id, delta: 1 });
  await nextState(gm, (st) => st.recent.some((e) => e.ctrId === id));
  await call(a.socket, 'player:counterRemove', { id });
  st = await nextState(gm, (st) => playerIn(st, a.id).counters.length === 0);
  assert.ok(!st.recent.some((e) => e.ctrId === id), 'changes to the removed counter are dropped');
  assert.deepEqual(await call(a.socket, 'player:undo'), { error: 'err.nothingToUndo' });
});

test('dice: d6, d20 and coin results in range, unknown kind refused, one roll per 2 seconds', async () => {
  const { roll } = require('../server/core/game');
  const realNow = roll.now;
  let now = Date.now();
  roll.now = () => now;
  try {
    const gm = await admin(srv);
    await reset(gm);
    await call(gm, 'admin:settings', { animations: false }); // a roll would lock the dice while it runs
    const [a, b, c] = await joinPlayers(srv, 3);
    assert.equal((await nextState(gm, () => true)).roll, null);
    const seen = new Set();
    let lastId = 0;
    for (let i = 0; i < 100; i++) {
      assert.deepEqual(await call(gm, 'admin:roll', { kind: 'd20' }), { ok: true });
      const st = await nextState(gm, (st) => st.roll && st.roll.id > lastId);
      assert.equal(st.roll.kind, 'd20');
      assert.equal(st.roll.by, 'gm');
      assert.ok(Number.isInteger(st.roll.result) && st.roll.result >= 1 && st.roll.result <= 20);
      seen.add(st.roll.result);
      lastId = st.roll.id;
    }
    assert.ok(seen.size > 1, 'more than one distinct value');
    assert.deepEqual(await call(gm, 'admin:roll', { kind: 'd8' }), { error: 'err.notPossible' });

    // Players roll in the lobby; a second roll within 2 s is refused, another player is not affected.
    assert.deepEqual(await call(a.socket, 'player:roll', { kind: 'd6' }), { ok: true });
    let st = await nextState(gm, (st) => st.roll && st.roll.by === a.id);
    assert.equal(st.roll.kind, 'd6');
    assert.ok(st.roll.result >= 1 && st.roll.result <= 6);
    assert.equal(st.roll.name, playerIn(st, a.id).name, 'the roll keeps the name for when the player leaves');
    assert.ok(st.roll.id > lastId);
    assert.deepEqual(await call(a.socket, 'player:roll', { kind: 'coin' }), { error: 'err.tooFast' });
    assert.deepEqual(await call(b.socket, 'player:roll', { kind: 'coin' }), { ok: true });
    assert.equal((await nextState(b.socket, (st) => st.roll && st.roll.kind === 'coin')).roll.by, b.id);
    st = await nextState(gm, (st) => st.roll && st.roll.by === b.id);
    assert.ok(['heads', 'tails'].includes(st.roll.result));
    assert.deepEqual(await call(c.socket, 'player:roll', { kind: 'nope' }), { error: 'err.notPossible' });
    now += 2100;
    assert.deepEqual(await call(a.socket, 'player:roll', { kind: 'coin' }), { ok: true });
  } finally {
    roll.now = realNow;
    await call(await admin(srv), 'admin:settings', { animations: true });
  }
});

test('drain: each opponent loses life, the gain is none, once or the sum; undo takes back everything', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b, c, d] = await joinPlayers(srv, 4);
  assert.deepEqual(await call(a.socket, 'player:drain', { n: 1, gain: 'none' }), { error: 'err.notPossible' }, 'not in the lobby');
  await call(gm, 'admin:start');
  const lives = (st) => [a, b, c, d].map((x) => playerIn(st, x.id).life);
  const drain = async (n, gain, want) => {
    assert.deepEqual(await call(a.socket, 'player:drain', { n, gain }), { ok: true });
    assert.deepEqual(lives(await nextState(gm, (st) => String(lives(st)) === String(want))), want);
  };
  const undo = async (want) => {
    assert.deepEqual(await call(a.socket, 'player:undo'), { ok: true });
    await nextState(gm, (st) => String(lives(st)) === String(want));
  };
  await drain(2, 'none', [40, 38, 38, 38]);
  assert.deepEqual(await call(b.socket, 'player:undo'), { error: 'err.nothingToUndo' }, 'only the one who did it can undo it');
  await undo([40, 40, 40, 40]);
  await drain(2, 'once', [42, 38, 38, 38]);
  await undo([40, 40, 40, 40]);
  await drain(3, 'sum', [49, 37, 37, 37]);
  await undo([40, 40, 40, 40]);
  for (const bad of [{ n: 0, gain: 'none' }, { n: 100, gain: 'none' }, { n: 1.5, gain: 'none' }, { n: '2', gain: 'none' }, { n: 2, gain: 'all' }, { n: 2 }]) {
    assert.deepEqual(await call(a.socket, 'player:drain', bad), { error: 'err.notPossible' }, JSON.stringify(bad));
  }
  // A player who is out neither loses life nor counts for the sum, and cannot drain.
  await call(gm, 'admin:life', { id: d.id, value: 0 });
  await drain(1, 'sum', [42, 39, 39, 0]);
  assert.deepEqual(await call(d.socket, 'player:drain', { n: 1, gain: 'none' }), { error: 'err.notPossible' });
});

test('drain: team mates are no opponents; a team with shared life loses for each of its players', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b, c, d] = await joinPlayers(srv, 4);
  for (const [p, team] of [[a, 1], [b, 1], [c, 2], [d, 2]]) await call(gm, 'admin:team', { id: p.id, team });
  await call(gm, 'admin:settings', { sharedLife: false });
  await call(gm, 'admin:start');
  const lives = (st) => [a, b, c, d].map((x) => playerIn(st, x.id).life);
  const start = lives(await nextState(gm, (st) => st.phase === 'running'))[0];
  await call(a.socket, 'player:drain', { n: 2, gain: 'none' });
  await nextState(gm, (st) => String(lives(st)) === String([start, start, start - 2, start - 2]));
  await call(a.socket, 'player:undo');
  await call(gm, 'admin:settings', { sharedLife: true });
  await call(a.socket, 'player:drain', { n: 2, gain: 'sum' });
  await nextState(gm, (st) => String(lives(st)) === String([start + 4, start + 4, start - 4, start - 4]));
  await call(a.socket, 'player:undo');
  await nextState(gm, (st) => String(lives(st)) === String([start, start, start, start]));
  await call(gm, 'admin:settings', { sharedLife: false });
});

test('drain sum: only the life that was really lost comes back (an opponent stops at 0)', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b, c] = await joinPlayers(srv, 3);
  await call(gm, 'admin:settings', { opts: { belowZero: false } });
  await call(gm, 'admin:start');
  await call(gm, 'admin:life', { id: b.id, value: 3 });
  const lives = (st) => [a, b, c].map((x) => playerIn(st, x.id).life);
  await call(a.socket, 'player:drain', { n: 10, gain: 'sum' });
  await nextState(gm, (st) => String(lives(st)) === String([53, 0, 30]));
  await call(a.socket, 'player:undo');
  await nextState(gm, (st) => String(lives(st)) === String([40, 3, 40]));
  await call(gm, 'admin:settings', { opts: { belowZero: true } });
});

test('commander damage that took no life: switching back to one commander gives nothing back', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:settings', { opts: { belowZero: false } });
  await call(gm, 'admin:start');
  await call(gm, 'admin:life', { id: a.id, value: 4 });
  await call(b.socket, 'player:partner', { on: true });
  await nextState(gm, (st) => playerIn(st, b.id).partner);
  await call(gm, 'admin:cmd', { id: a.id, fromId: b.id, delta: 5, slot: 2 });
  await call(gm, 'admin:cmd', { id: a.id, fromId: b.id, delta: 5, slot: 2 });
  await nextState(gm, (st) => playerIn(st, a.id).life === 0 && VL.cmdValue(playerIn(st, a.id), b.id, 2) === 10);
  await call(b.socket, 'player:partner', { on: false });
  const st = await nextState(gm, (st) => !playerIn(st, b.id).partner);
  assert.equal(playerIn(st, a.id).life, 4, 'the damage that took no life gives no life back');
  await call(gm, 'admin:settings', { opts: { belowZero: true } });
});

test('commander damage that took no life: counting it down gives back only the life taken', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:settings', { opts: { belowZero: false } });
  await call(gm, 'admin:start');
  await call(gm, 'admin:life', { id: a.id, value: 4 });
  await call(gm, 'admin:cmd', { id: a.id, fromId: b.id, delta: 5, slot: 1 });
  await nextState(gm, (st) => playerIn(st, a.id).life === 0);
  await call(gm, 'admin:cmd', { id: a.id, fromId: b.id, delta: -5, slot: 1 });
  await nextState(gm, (st) => playerIn(st, a.id).life === 4 && VL.cmdValue(playerIn(st, a.id), b.id) === 0);
  await call(gm, 'admin:settings', { opts: { belowZero: true } });
});

test('concede: out of the game but still shown, can be taken back, cleared by a new game', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b, c] = await joinPlayers(srv, 3);
  assert.deepEqual(await call(a.socket, 'player:concede', { on: true }), { error: 'err.notPossible' }, 'not in the lobby');
  await call(gm, 'admin:start');
  assert.deepEqual(await call(a.socket, 'player:concede', { on: true }), { ok: true });
  let st = await nextState(gm, (st) => playerIn(st, a.id).conceded);
  assert.equal(playerIn(st, a.id).life, 40, 'life stays');
  assert.equal(VL.isDead(playerIn(st, a.id), st), true);
  assert.equal(VL.winner(st), null);
  assert.deepEqual(await call(a.socket, 'player:concede', { on: false }), { ok: true });
  st = await nextState(gm, (st) => !playerIn(st, a.id).conceded);
  assert.equal(VL.isDead(playerIn(st, a.id), st), false);
  // The console can do it for an absent phone; the last one left wins.
  assert.deepEqual(await call(gm, 'admin:concede', { id: a.id, on: true }), { ok: true });
  assert.deepEqual(await call(gm, 'admin:concede', { id: 'nobody', on: true }), { error: 'err.playerNotFound' });
  await call(b.socket, 'player:concede', { on: true });
  st = await nextState(gm, (st) => playerIn(st, b.id).conceded);
  assert.equal(VL.winner(st).players[0].id, c.id);
  assert.deepEqual(await call(c.socket, 'player:concede', { on: true }), { error: 'err.notPossible' }, 'the game is decided');
  await call(gm, 'admin:restart');
  st = await nextState(gm, (st) => st.players.every((p) => !p.conceded));
  assert.equal(st.phase, 'running');
});

test('concede: the turn and the markers go to the next player', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const players = await joinPlayers(srv, 3);
  await call(gm, 'admin:settings', { turnTimer: 0 });
  await call(gm, 'admin:table', { action: 'autofill' });
  await call(gm, 'admin:start');
  await call(gm, 'admin:turn', { action: 'skipConfirm' });
  let st = await nextState(gm, (st) => st.turn.status === 'running');
  const [first, second] = st.turn.order;
  await call(gm, 'admin:marker', { kind: 'monarch', id: first });
  await call(players.find((p) => p.id === first).socket, 'player:concede', { on: true });
  st = await nextState(gm, (st) => playerIn(st, first).conceded);
  assert.equal(st.turn.order[st.turn.active], second);
  assert.deepEqual(st.markers, { monarch: second, initiative: null });
  // Without turns nobody knows who is next: the marker becomes free.
  await call(gm, 'admin:settings', { turnTimer: null });
  await call(gm, 'admin:restart');
  await call(gm, 'admin:marker', { kind: 'initiative', id: second });
  await call(players.find((p) => p.id === second).socket, 'player:concede', { on: true });
  st = await nextState(gm, (st) => playerIn(st, second).conceded);
  assert.equal(st.markers.initiative, null);
});

test('rules: format and goal are locked while a game runs, not after it is won', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  for (const data of [{ format: 'lorcana' }, { goal: 20 }, { goal: null }]) assert.equal((await call(gm, 'admin:settings', data)).error, 'err.modeLocked');
  assert.equal((await call(gm, 'admin:settings', { language: 'en' })).ok, true, 'the rest can be changed');
  await call(b.socket, 'player:concede', { on: true });
  assert.equal((await call(gm, 'admin:settings', { format: 'brawl' })).ok, true);
  assert.equal(playerIn(await nextState(gm, (s) => s.settings.format === 'brawl'), a.id).life, 40, 'the finished game stays as it was');
});

test('rules: in a running game with a goal, points and life cannot change into each other', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await joinPlayers(srv, 2);
  assert.equal((await call(gm, 'admin:settings', { startingLife: 0, goal: 20 })).ok, true);
  await call(gm, 'admin:start');
  assert.equal((await call(gm, 'admin:settings', { startingLife: 20 })).error, 'err.modeLocked');
  assert.equal((await call(gm, 'admin:settings', { startingLife: 0, language: 'en' })).ok, true, 'the rest can be changed');
});

test('rules: life buttons follow the steps, parts that are off are refused', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:settings', { steps: [2, 10], parts: { poison: false, dice: false, concede: false, counters: false, tax: false } });
  await call(gm, 'admin:start');
  for (const delta of [2, -10, 10]) assert.deepEqual(await call(a.socket, 'player:life', { delta }), { ok: true });
  for (const delta of [1, 5, -5, 0]) assert.deepEqual(await call(a.socket, 'player:life', { delta }), { error: 'err.notPossible' });
  assert.equal((await call(a.socket, 'player:poison', { delta: 1 })).error, 'err.partOff');
  assert.equal((await call(gm, 'admin:poison', { id: a.id, delta: 1 })).error, 'err.partOff');
  assert.equal((await call(a.socket, 'player:tax', { delta: 2 })).error, 'err.partOff');
  assert.equal((await call(a.socket, 'player:counterAdd', { name: 'X' })).error, 'err.partOff');
  assert.equal((await call(a.socket, 'player:roll', { kind: 'd6' })).error, 'err.partOff');
  assert.equal((await call(gm, 'admin:roll', { kind: 'd6' })).error, 'err.partOff');
  await call(gm, 'admin:settings', { parts: { drain: false } });
  assert.equal((await call(a.socket, 'player:drain', { n: 1, gain: 'none' })).error, 'err.partOff');
  assert.equal((await call(a.socket, 'player:concede', { on: true })).error, 'err.notPossible');
  assert.equal((await call(a.socket, 'player:cmd', { fromId: b.id, delta: 1 })).ok, true, 'a part that is on works');
  // Poison off: ten counters do not eliminate; the old value stays but does not count.
  await call(gm, 'admin:settings', { parts: { poison: true } });
  await call(a.socket, 'player:poison', { delta: 1 });
  assert.equal(playerIn(await nextState(gm, (s) => playerIn(s, a.id).poison === 1), a.id).poison, 1);
});

test('rules: a goal wins, nobody is out at 0 life, life stays at 0 or more, undo respects it', async () => {
  const VL = require('../public/common.js');
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:settings', { format: 'lorcana' });
  await call(gm, 'admin:start');
  assert.deepEqual(await call(a.socket, 'player:life', { delta: -1 }), { ok: true });
  let st = await nextState(gm, (s) => s.phase === 'running');
  assert.equal(playerIn(st, a.id).life, 0);
  assert.equal(VL.isDead(playerIn(st, a.id), st), false);
  assert.equal(VL.winner(st), null);
  await call(a.socket, 'player:life', { delta: 1 });
  assert.deepEqual(await call(a.socket, 'player:undo'), { ok: true });
  st = await nextState(gm, (s) => playerIn(s, a.id).life === 0);
  await call(gm, 'admin:life', { id: b.id, value: 19 });
  await call(b.socket, 'player:life', { delta: 1 });
  st = await nextState(gm, (s) => playerIn(s, b.id).life === 20);
  assert.equal(VL.winner(st).players[0].id, b.id);
  await call(gm, 'admin:life', { id: a.id, value: -5 });
  assert.equal(playerIn(await nextState(gm, (s) => s.phase === 'running'), a.id).life, 0, 'the console cannot go below 0 either');
});

test('dice: a running roll locks new ones, City\'s blessing for any number of players', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await call(gm, 'admin:settings', { animations: true });
  const [a, b] = await joinPlayers(srv, 2);
  assert.equal((await call(a.socket, 'player:roll', { kind: 'd6' })).ok, true);
  const st = await nextState(gm, (s) => s.roll && s.roll.by === a.id);
  assert.ok(st.roll.until - st.roll.at > 0, 'the lock has a length');
  assert.equal((await call(b.socket, 'player:roll', { kind: 'd6' })).error, 'err.rollRunning');
  assert.equal((await call(gm, 'admin:roll', { kind: 'd6' })).error, 'err.rollRunning');
  await call(gm, 'admin:settings', { animations: false });
  await call(gm, 'admin:start');
  assert.equal((await call(a.socket, 'player:blessing', { on: true })).ok, true);
  assert.equal((await call(gm, 'admin:blessing', { id: b.id, on: true })).ok, true);
  const s2 = await nextState(gm, (s) => s.players.every((p) => p.blessing));
  assert.equal(s2.players.length, 2);
  await call(gm, 'admin:restart');
  assert.ok((await nextState(gm, (s) => s.players.every((p) => !p.blessing))), 'a new game resets it');
});
