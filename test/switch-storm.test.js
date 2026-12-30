// The storm counter: spells of the current turn for the whole table (state.shared.storm), at the core.
'use strict';

const { test, before } = require('node:test');
const VL = require('../public/common.js');
const assert = require('node:assert/strict');
const { call, nextState, admin, joinPlayers } = require('./helpers');
const { startCore } = require('./core-host');

let srv;
before(() => { srv = startCore(); });

// Fresh lobby with the default settings; the storm part is on only where a test asks for it.
async function reset(gm, storm = true) {
  await call(gm, 'admin:resetAll');
  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:settings', { format: 'commander', cmdAffectsLife: true, startMode: 'auto', turnTimer: null, parts: { attack: false, storm } });
}

test('storm: players and the game master count up and down, never below 0 or above 999', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  assert.deepEqual(await call(a.socket, 'player:shared', { kind: 'storm', value: 1 }), { ok: true });
  assert.deepEqual(await call(b.socket, 'player:shared', { kind: 'storm', value: 1 }), { ok: true });
  assert.deepEqual(await call(gm, 'admin:shared', { kind: 'storm', value: 1 }), { ok: true });
  assert.equal((await nextState(gm, (st) => st.shared.storm === 3)).shared.storm, 3);
  await call(a.socket, 'player:shared', { kind: 'storm', value: -1 });
  await call(gm, 'admin:shared', { kind: 'storm', value: -1 });
  await call(gm, 'admin:shared', { kind: 'storm', value: -1 });
  await call(gm, 'admin:shared', { kind: 'storm', value: -1 });
  assert.equal((await nextState(gm, (st) => st.shared.storm === 0)).shared.storm, 0, 'never below 0');
  for (let i = 0; i < 1000; i++) await call(gm, 'admin:shared', { kind: 'storm', value: 1 });
  assert.equal((await nextState(gm, (st) => st.shared.storm === 999)).shared.storm, 999, 'at most 999');
});

test('storm: refused when the part is off, in the lobby and for values other than 1, -1, 0', async () => {
  const gm = await admin(srv);
  await reset(gm, false);
  const [a] = await joinPlayers(srv, 1);
  await call(gm, 'admin:start');
  assert.equal((await call(a.socket, 'player:shared', { kind: 'storm', value: 1 })).error, 'err.partOff');
  assert.equal((await call(gm, 'admin:shared', { kind: 'storm', value: 1 })).error, 'err.partOff');
  await call(gm, 'admin:settings', { parts: { storm: true } });
  for (const value of [5, 'x', null, 2]) {
    assert.equal((await call(a.socket, 'player:shared', { kind: 'storm', value })).error, 'err.notPossible');
  }
  await call(gm, 'admin:toLobby');
  assert.equal((await call(gm, 'admin:shared', { kind: 'storm', value: 1 })).error, 'err.notPossible', 'not in the lobby');
});

test('storm: 0 sets it back, and each turn step does too', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const ps = await joinPlayers(srv, 3);
  await call(gm, 'admin:settings', { turnTimer: 0 });
  await call(gm, 'admin:start');
  await call(gm, 'admin:table', { action: 'autofill' });
  await call(gm, 'admin:turn', { action: 'fixOrder' });
  let st = await nextState(gm, (st) => st.turn.status === 'confirm');
  const byId = Object.fromEntries(ps.map((p) => [p.id, p.socket]));
  for (const id of st.turn.order) await call(byId[id], 'player:confirmOrder', { ok: true });
  st = await nextState(gm, (st) => st.turn.status === 'running');
  const order = st.turn.order;

  await call(gm, 'admin:shared', { kind: 'storm', value: 1 });
  await call(gm, 'admin:shared', { kind: 'storm', value: 1 });
  await nextState(gm, (st) => st.shared.storm === 2);
  assert.deepEqual(await call(gm, 'admin:shared', { kind: 'storm', value: 0 }), { ok: true });
  assert.equal((await nextState(gm, (st) => st.shared.storm === 0)).shared.storm, 0, 'reset to 0');

  await call(gm, 'admin:shared', { kind: 'storm', value: 1 });
  await call(byId[order[0]], 'player:endTurn');
  assert.equal((await nextState(gm, (st) => st.turn.active === 1 && st.shared.storm === 0)).shared.storm, 0, 'next turn');
  await call(gm, 'admin:shared', { kind: 'storm', value: 1 });
  await call(gm, 'admin:turn', { action: 'prev' });
  assert.equal((await nextState(gm, (st) => st.turn.active === 0 && st.shared.storm === 0)).shared.storm, 0, 'previous turn');
});

test('storm: a new game starts at 0', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  await call(gm, 'admin:shared', { kind: 'storm', value: 1 });
  await nextState(gm, (st) => st.shared.storm === 1);
  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:start');
  const st = await nextState(gm, (st) => st.phase === 'running');
  assert.equal(st.shared.storm, 0);
});
