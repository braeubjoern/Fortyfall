// The day/night switch: one value for the whole table (state.shared.dayNight), through the events of phones and console.
'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { call, nextState, admin, joinPlayers } = require('./helpers');
const { startCore } = require('./core-host');

let srv;
before(() => { srv = startCore(); });

// Fresh lobby with the default settings, the day/night part switched on or off.
async function reset(gm, dayNight = true) {
  await call(gm, 'admin:resetAll');
  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:settings', { format: 'commander', cmdAffectsLife: true, startMode: 'auto', turnTimer: null, parts: { attack: false, dayNight } });
}

test('day/night: players and the game master set day, night or neither; other values are refused', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a] = await joinPlayers(srv, 1);
  await call(gm, 'admin:start');
  assert.equal((await call(a.socket, 'player:shared', { kind: 'dayNight', value: 'day' })).ok, true);
  assert.equal((await nextState(gm, (s) => s.shared.dayNight === 'day')).shared.dayNight, 'day');
  assert.equal((await call(gm, 'admin:shared', { kind: 'dayNight', value: 'night' })).ok, true);
  assert.equal((await nextState(gm, (s) => s.shared.dayNight === 'night')).shared.dayNight, 'night');
  // The game master corrects a mistake: back to neither.
  assert.equal((await call(gm, 'admin:shared', { kind: 'dayNight', value: null })).ok, true);
  assert.equal((await nextState(gm, (s) => s.shared.dayNight === null)).shared.dayNight, null);
  for (const value of ['dusk', 1, true, undefined]) {
    assert.equal((await call(a.socket, 'player:shared', { kind: 'dayNight', value })).error, 'err.notPossible');
    assert.equal((await call(gm, 'admin:shared', { kind: 'dayNight', value })).error, 'err.notPossible');
  }
});

test('day/night: refused while the part is off and in the lobby', async () => {
  const gm = await admin(srv);
  await reset(gm, false);
  const [a] = await joinPlayers(srv, 1);
  assert.equal((await call(a.socket, 'player:shared', { kind: 'dayNight', value: 'day' })).error, 'err.notPossible', 'lobby');
  await call(gm, 'admin:start');
  assert.equal((await call(a.socket, 'player:shared', { kind: 'dayNight', value: 'day' })).error, 'err.partOff');
  assert.equal((await call(gm, 'admin:shared', { kind: 'dayNight', value: 'day' })).error, 'err.partOff');
  await call(gm, 'admin:settings', { parts: { dayNight: true } });
  assert.equal((await call(gm, 'admin:shared', { kind: 'dayNight', value: 'day' })).ok, true, 'works once switched on');
});

test('day/night: a new game starts with neither', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await joinPlayers(srv, 1);
  await call(gm, 'admin:start');
  await call(gm, 'admin:shared', { kind: 'dayNight', value: 'night' });
  await nextState(gm, (s) => s.shared.dayNight === 'night');
  await call(gm, 'admin:restart');
  assert.equal((await nextState(gm, (s) => s.shared.dayNight === null)).shared.dayNight, null);
});
