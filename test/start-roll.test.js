// The starting player by dice (settings.startMode 'roll', the default): everybody rolls a d20, ties roll again.
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startCore } = require('./core-host');
const { call, admin, joinPlayers } = require('./helpers');
const random = require('../server/core/random');
const { completeState, freshState } = require('../server/core/state');

let gm, ps, next;
const real = random.int;
beforeEach(async (t) => {
  const core = startCore();
  gm = await admin(core);
  await call(gm, 'admin:settings', { startMode: 'roll' });
  ps = await joinPlayers(core, 3);
  random.int = (a, b) => (a === 1 && b === 21 ? next.shift() : real(a, b));
  t.after(() => { random.int = real; });
});
const roll = (i) => call(ps[i].socket, 'player:startRoll', {});
const st = () => gm.last;

test('the highest roll begins, and only once all have rolled', async () => {
  next = [7, 19, 3];
  await call(gm, 'admin:settings', { turnTimer: 60 });
  await call(gm, 'admin:start');
  assert.equal(st().startPlayerId, null);
  assert.deepEqual(st().startRoll.open, ps.map((p) => p.id));
  assert.deepEqual(await roll(0), { ok: true });
  assert.ok((await roll(0)).error, 'one roll each');
  await roll(1);
  assert.equal(st().startPlayerId, null);
  assert.equal(st().turn.status, 'off', 'no turns before that');
  await roll(2);
  assert.equal(st().startPlayerId, ps[1].id);
  assert.notEqual(st().startRoll.doneAt, null);
  assert.deepEqual(ps.map((p) => st().startRoll.rolls[p.id].result), [7, 19, 3], 'all dice stay');
  assert.notEqual(st().turn.status, 'off', 'the turns begin');
});

test('a tie: only those players roll again, the roll of the others does not count any more', async () => {
  next = [20, 20, 15, 2, 4];
  await call(gm, 'admin:start');
  for (const i of [0, 1, 2]) await roll(i);
  assert.equal(st().startPlayerId, null);
  assert.equal(st().startRoll.tie, true);
  assert.deepEqual(st().startRoll.open, [ps[0].id, ps[1].id]);
  assert.ok((await roll(2)).error);
  await roll(0);
  await roll(1);
  assert.equal(st().startPlayerId, ps[1].id, '4 beats 2, the 15 is out of it');
});

test('a player who leaves does not hold up the others', async () => {
  next = [5, 9];
  await call(gm, 'admin:start');
  await roll(0);
  await roll(1);
  await call(gm, 'admin:kick', { id: ps[2].id });
  assert.equal(st().startPlayerId, ps[1].id);
});

test('the game master can end the rolls with a draw, and later start new ones', async () => {
  next = [5];
  await call(gm, 'admin:start');
  await roll(0);
  await call(gm, 'admin:rerollStart');
  assert.ok(st().startPlayerId);
  assert.equal(st().startRoll, null);
  await call(gm, 'admin:rerollStart');
  assert.equal(st().startPlayerId, null);
  assert.equal(st().startRoll.open.length, 3);
  await call(gm, 'admin:toLobby');
  assert.equal(st().startRoll, null);
  assert.ok((await call(gm, 'admin:settings', { startMode: 'x' })).error);
});

test('settings of older versions: rolling is the default, a draw by hand stays', () => {
  const mode = (settings) => completeState({ ...freshState(), settings }).settings;
  assert.equal(mode({}).startMode, 'roll');
  assert.equal(mode({ autoStart: true }).startMode, 'roll');
  assert.equal(mode({ autoStart: false }).startMode, 'manual');
  assert.equal(mode({ autoStart: false }).autoStart, undefined);
});
