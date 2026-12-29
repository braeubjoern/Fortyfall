// Direct attack: who may, the block question, undo, monarch and initiative, teams.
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
  await call(gm, 'admin:settings', { format: 'commander', cmdAffectsLife: true, autoStart: true, turnTimer: null, parts: { attack: false } });
}
const playerIn = (st, id) => st.players.find((p) => p.id === id);

// Running game with the mode on; returns the players.
async function attackGame(gm, n = 2) {
  await reset(gm);
  const ps = await joinPlayers(srv, n);
  await call(gm, 'admin:settings', { parts: { attack: true } });
  await call(gm, 'admin:start');
  await nextState(gm, (st) => st.phase === 'running' && st.settings.parts.attack);
  return ps;
}

test('attack: only with the mode on and while the game runs', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  assert.deepEqual(await call(a.socket, 'player:attack', { to: b.id, dmg: 3, cmd: 0, slot: 1 }), { error: 'err.partOff' }, 'mode off');
  await call(gm, 'admin:settings', { parts: { attack: true } });
  await call(gm, 'admin:toLobby');
  assert.deepEqual(await call(a.socket, 'player:attack', { to: b.id, dmg: 3, cmd: 0, slot: 1 }), { error: 'err.notPossible' }, 'lobby');
  await call(gm, 'admin:start');
  assert.deepEqual(await call(a.socket, 'player:attack', { to: b.id, dmg: 7, cmd: 3, slot: 1 }), { ok: true });
  const st = await nextState(gm, (st) => st.attacks.length === 1);
  const at = st.attacks[0];
  assert.match(at.id, /^[0-9a-f]{8}$/);
  assert.deepEqual({ from: at.from, to: at.to, dmg: at.dmg, cmd: at.cmd, slot: at.slot }, { from: a.id, to: b.id, dmg: 7, cmd: 3, slot: 1 });
  assert.equal(typeof at.at, 'number');
});

test('attack: validation', async () => {
  const gm = await admin(srv);
  const [a, b, c, d] = await attackGame(gm, 4);
  const bad = async (data) => assert.deepEqual(await call(a.socket, 'player:attack', { cmd: 0, slot: 1, ...data }), { error: 'err.notPossible' }, JSON.stringify(data));
  await bad({ to: a.id, dmg: 3 });
  await bad({ to: 'nobody', dmg: 3 });
  await bad({ to: b.id, dmg: 0 });
  await bad({ to: b.id, dmg: 100 });
  await bad({ to: b.id, dmg: 2.5 });
  await bad({ to: b.id, dmg: '3' });
  await bad({ to: b.id, dmg: 3, cmd: 4 });
  await bad({ to: b.id, dmg: 3, cmd: -1 });
  await bad({ to: b.id, dmg: 3, cmd: 1, slot: 2 });
  await bad({ to: b.id, dmg: 3, slot: 3 });
  assert.deepEqual(await call(a.socket, 'player:attack', { to: b.id, dmg: 99, cmd: 99, slot: 1 }), { ok: true });
  assert.deepEqual(await call(a.socket, 'player:attack', { to: b.id, dmg: 1, cmd: 0, slot: 1 }), { error: 'err.attackOpen' });
  assert.deepEqual(await call(b.socket, 'player:attack', { to: a.id, dmg: 1, cmd: 0, slot: 1 }), { ok: true }, 'the other direction is a different pair');
  assert.deepEqual(await call(a.socket, 'player:attack', { to: c.id, dmg: 1, cmd: 0, slot: 1 }), { ok: true });
});

test('attack: block answers the rest, only the defender, applied once, undo reverts it together', async () => {
  const gm = await admin(srv);
  const [a, b, c] = await attackGame(gm, 3);
  await call(a.socket, 'player:attack', { to: b.id, dmg: 7, cmd: 3, slot: 1 });
  let st = await nextState(gm, (st) => st.attacks.length === 1);
  const id = st.attacks[0].id;
  assert.deepEqual(await call(a.socket, 'player:block', { id, block: 0, blockCmd: 0 }), { error: 'err.notPossible' }, 'attacker');
  assert.deepEqual(await call(c.socket, 'player:block', { id, block: 0, blockCmd: 0 }), { error: 'err.notPossible' }, 'third player');
  assert.deepEqual(await call(b.socket, 'player:block', { id, block: 5, blockCmd: 0 }), { error: 'err.notPossible' }, 'more than the normal part');
  assert.deepEqual(await call(b.socket, 'player:block', { id, block: 0, blockCmd: 4 }), { error: 'err.notPossible' }, 'more than the commander part');
  assert.deepEqual(await call(b.socket, 'player:block', { id, block: 1.5, blockCmd: 0 }), { error: 'err.notPossible' });
  assert.deepEqual(await call(b.socket, 'player:block', { id, block: 1, blockCmd: 1 }), { ok: true });
  assert.deepEqual(await call(b.socket, 'player:block', { id, block: 1, blockCmd: 1 }), { error: 'err.notPossible' }, 'double tap');
  st = await nextState(gm, (st) => st.attacks.length === 0);
  assert.equal(playerIn(st, b.id).life, 40 - 3 - 2, 'normal 3 plus commander 2 (life on)');
  assert.equal(VL.cmdValue(playerIn(st, b.id), a.id), 2);
  assert.equal(st.recent.length, 2);
  assert.equal(st.recent[0].group, st.recent[1].group);
  assert.deepEqual(st.recent.map((e) => e.by), [b.id, b.id]);

  // A later tap does not merge into the attack's entries.
  await call(b.socket, 'player:life', { delta: -1 });
  st = await nextState(gm, (st) => st.recent.length === 3);
  assert.deepEqual(st.recent.map((e) => e.delta), [-3, 2, -1], 'life entry of the attack kept apart from the tap');
  assert.deepEqual(await call(b.socket, 'player:undo'), { ok: true }, 'the tap');
  assert.deepEqual(await call(b.socket, 'player:undo'), { ok: true }, 'the whole attack');
  st = await nextState(gm, (st) => st.recent.length === 0);
  assert.equal(playerIn(st, b.id).life, 40);
  assert.equal(b.id in playerIn(st, b.id).cmd, false);
  assert.deepEqual(playerIn(st, b.id).cmd, {});
  assert.deepEqual(await call(b.socket, 'player:undo'), { error: 'err.nothingToUndo' });

  // Commander damage that does not take life; a full block removes the attack and records nothing.
  await call(gm, 'admin:settings', { cmdAffectsLife: false });
  await call(a.socket, 'player:attack', { to: b.id, dmg: 7, cmd: 3, slot: 1 });
  st = await nextState(gm, (st) => st.attacks.length === 1);
  await call(b.socket, 'player:block', { id: st.attacks[0].id, block: 1, blockCmd: 1 });
  st = await nextState(gm, (st) => st.attacks.length === 0);
  assert.equal(playerIn(st, b.id).life, 37);
  assert.equal(VL.cmdValue(playerIn(st, b.id), a.id), 2);
  await call(b.socket, 'player:undo');
  await call(a.socket, 'player:attack', { to: b.id, dmg: 7, cmd: 3, slot: 1 });
  st = await nextState(gm, (st) => st.attacks.length === 1);
  assert.deepEqual(await call(b.socket, 'player:block', { id: st.attacks[0].id, block: 4, blockCmd: 3 }), { ok: true });
  st = await nextState(gm, (st) => st.attacks.length === 0);
  assert.equal(playerIn(st, b.id).life, 40);
  assert.deepEqual(st.recent, []);
  assert.deepEqual(await call(b.socket, 'player:undo'), { error: 'err.nothingToUndo' });
});

test('attack: damage to the monarch makes the attacker the monarch; undo gives it back', async () => {
  const gm = await admin(srv);
  const [a, b, c] = await attackGame(gm, 3);
  const attack = async (from, to, dmg, cmd, block, blockCmd) => {
    await call(from.socket, 'player:attack', { to: to.id, dmg, cmd, slot: 1 });
    const st = await nextState(gm, (st) => st.attacks.length === 1);
    assert.deepEqual(await call(to.socket, 'player:block', { id: st.attacks[0].id, block, blockCmd }), { ok: true });
    return nextState(gm, (st) => st.attacks.length === 0);
  };
  await call(gm, 'admin:marker', { kind: 'monarch', id: b.id });
  let st = await attack(a, b, 3, 0, 3, 0);
  assert.equal(st.markers.monarch, b.id, 'everything blocked: no damage, the crown stays');
  st = await attack(c, a, 2, 0, 0, 0);
  assert.equal(st.markers.monarch, b.id, 'damage to someone else does not move it');
  st = await attack(a, b, 4, 2, 2, 0);
  assert.equal(st.markers.monarch, a.id, 'only commander damage got through: still damage');
  assert.equal(VL.cmdValue(playerIn(st, b.id), a.id), 2);

  // The defender's undo reverts the damage and gives the crown back.
  assert.deepEqual(await call(b.socket, 'player:undo'), { ok: true });
  st = await nextState(gm, (st) => st.markers.monarch === b.id);
  assert.equal(VL.cmdValue(playerIn(st, b.id), a.id), 0);

  // Unless the crown has moved on since: then undo only reverts the damage.
  st = await attack(a, b, 1, 0, 0, 0);
  assert.equal(st.markers.monarch, a.id);
  await call(gm, 'admin:marker', { kind: 'monarch', id: c.id });
  assert.deepEqual(await call(b.socket, 'player:undo'), { ok: true });
  st = await nextState(gm, (st) => playerIn(st, b.id).life === 40);
  assert.equal(st.markers.monarch, c.id);
});

test('attack: damage to the player with the initiative takes it; undo gives it back', async () => {
  const gm = await admin(srv);
  const [a, b, c] = await attackGame(gm, 3);
  const attack = async (from, to, dmg, cmd, block, blockCmd) => {
    await call(from.socket, 'player:attack', { to: to.id, dmg, cmd, slot: 1 });
    const st = await nextState(gm, (st) => st.attacks.length === 1);
    assert.deepEqual(await call(to.socket, 'player:block', { id: st.attacks[0].id, block, blockCmd }), { ok: true });
    return nextState(gm, (st) => st.attacks.length === 0);
  };
  await call(gm, 'admin:marker', { kind: 'initiative', id: b.id });
  await call(gm, 'admin:marker', { kind: 'monarch', id: b.id });
  let st = await attack(a, b, 2, 0, 2, 0);
  assert.equal(st.markers.initiative, b.id, 'everything blocked: it stays');
  st = await attack(a, b, 3, 1, 1, 0);
  assert.deepEqual(st.markers, { monarch: a.id, initiative: a.id }, 'both markers go to the attacker');

  // Undo gives back both.
  assert.deepEqual(await call(b.socket, 'player:undo'), { ok: true });
  st = await nextState(gm, (st) => st.markers.initiative === b.id);
  assert.equal(st.markers.monarch, b.id);

  // Only what has not moved on since comes back.
  st = await attack(a, b, 1, 0, 0, 0);
  await call(gm, 'admin:marker', { kind: 'initiative', id: c.id });
  assert.deepEqual(await call(b.socket, 'player:undo'), { ok: true });
  st = await nextState(gm, (st) => st.markers.monarch === b.id);
  assert.equal(st.markers.initiative, c.id);
});

test('attack: second commander counts for the attacker\'s slot 2', async () => {
  const gm = await admin(srv);
  const [a, b] = await attackGame(gm, 2);
  await call(a.socket, 'player:partner', { on: true });
  assert.deepEqual(await call(a.socket, 'player:attack', { to: b.id, dmg: 4, cmd: 4, slot: 2 }), { ok: true });
  let st = await nextState(gm, (st) => st.attacks.length === 1);
  await call(b.socket, 'player:block', { id: st.attacks[0].id, block: 0, blockCmd: 1 });
  st = await nextState(gm, (st) => st.attacks.length === 0);
  assert.equal(VL.cmdValue(playerIn(st, b.id), a.id, 2), 3);
  assert.equal(playerIn(st, b.id).life, 37);
});

test('attack: withdraw by the attacker only; the console confirms or withdraws', async () => {
  const gm = await admin(srv);
  const [a, b] = await attackGame(gm, 2);
  await call(a.socket, 'player:attack', { to: b.id, dmg: 2, cmd: 0, slot: 1 });
  let st = await nextState(gm, (st) => st.attacks.length === 1);
  const id = st.attacks[0].id;
  assert.deepEqual(await call(b.socket, 'player:attackWithdraw', { id }), { error: 'err.notPossible' });
  assert.deepEqual(await call(a.socket, 'player:attackWithdraw', { id }), { ok: true });
  assert.deepEqual(await call(a.socket, 'player:attackWithdraw', { id }), { error: 'err.notPossible' });
  st = await nextState(gm, (st) => st.attacks.length === 0);
  assert.equal(playerIn(st, b.id).life, 40);

  await call(a.socket, 'player:attack', { to: b.id, dmg: 6, cmd: 2, slot: 1 });
  st = await nextState(gm, (st) => st.attacks.length === 1);
  assert.deepEqual(await call(gm, 'admin:attackConfirm', { id: st.attacks[0].id }), { ok: true });
  st = await nextState(gm, (st) => st.attacks.length === 0);
  assert.equal(playerIn(st, b.id).life, 40 - 6 - 0, 'full damage; commander damage takes its life once');
  assert.equal(VL.cmdValue(playerIn(st, b.id), a.id), 2);
  assert.deepEqual(st.recent.map((e) => e.by), ['gm', 'gm']);
  assert.deepEqual(await call(b.socket, 'player:undo'), { error: 'err.nothingToUndo' }, 'the console\'s answer is not the player\'s');
  assert.deepEqual(await call(gm, 'admin:attackConfirm', { id: 'deadbeef' }), { error: 'err.notPossible' });

  await call(a.socket, 'player:attack', { to: b.id, dmg: 2, cmd: 0, slot: 1 });
  st = await nextState(gm, (st) => st.attacks.length === 1);
  assert.deepEqual(await call(gm, 'admin:attackWithdraw', { id: st.attacks[0].id }), { ok: true });
  assert.deepEqual(await call(gm, 'admin:attackWithdraw', { id: st.attacks[0].id }), { error: 'err.notPossible' });
  await nextState(gm, (st) => st.attacks.length === 0);
});

test('attack: the defender asks to cancel, only the attacker can accept or decline', async () => {
  const gm = await admin(srv);
  const [a, b, c] = await attackGame(gm, 3);
  await call(a.socket, 'player:attack', { to: b.id, dmg: 4, cmd: 0, slot: 1 });
  let st = await nextState(gm, (st) => st.attacks.length === 1);
  const id = st.attacks[0].id;
  assert.equal(st.attacks[0].cancel, false);
  assert.deepEqual(await call(a.socket, 'player:attackCancel', { id }), { error: 'err.notPossible' }, 'not the attacker');
  assert.deepEqual(await call(c.socket, 'player:attackCancel', { id }), { error: 'err.notPossible' }, 'not a bystander');
  assert.deepEqual(await call(b.socket, 'player:attackCancel', { id }), { ok: true });
  st = await nextState(gm, (st) => st.attacks[0] && st.attacks[0].cancel === true);
  assert.deepEqual(await call(b.socket, 'player:attackCancel', { id }), { error: 'err.notPossible' }, 'asked already');
  assert.deepEqual(await call(b.socket, 'player:attackKeep', { id }), { error: 'err.notPossible' }, 'the defender cannot decline');
  assert.deepEqual(await call(a.socket, 'player:attackKeep', { id }), { ok: true }, 'the attacker declines');
  st = await nextState(gm, (st) => st.attacks[0] && st.attacks[0].cancel === false);
  assert.deepEqual(await call(a.socket, 'player:attackKeep', { id }), { error: 'err.notPossible' }, 'nothing to decline');
  // Asked again: the attacker accepts by withdrawing; nothing happens to life.
  assert.deepEqual(await call(b.socket, 'player:attackCancel', { id }), { ok: true });
  await nextState(gm, (st) => st.attacks[0] && st.attacks[0].cancel === true);
  assert.deepEqual(await call(a.socket, 'player:attackWithdraw', { id }), { ok: true });
  st = await nextState(gm, (st) => st.attacks.length === 0);
  assert.equal(playerIn(st, b.id).life, 40);
  // While asking, the defender can still answer with a block.
  await call(a.socket, 'player:attack', { to: b.id, dmg: 3, cmd: 0, slot: 1 });
  st = await nextState(gm, (st) => st.attacks.length === 1);
  await call(b.socket, 'player:attackCancel', { id: st.attacks[0].id });
  await nextState(gm, (st) => st.attacks[0] && st.attacks[0].cancel === true);
  assert.deepEqual(await call(b.socket, 'player:block', { id: st.attacks[0].id, block: 1, blockCmd: 0 }), { ok: true });
  st = await nextState(gm, (st) => st.attacks.length === 0);
  assert.equal(playerIn(st, b.id).life, 38);
});

test('attack: dropped when a player leaves, on lobby, new game, mode off and one commander again', async () => {
  const gm = await admin(srv);
  let [a, b, c] = await attackGame(gm, 3);
  const open = async (from, to, extra = {}) => {
    assert.deepEqual(await call(from.socket, 'player:attack', { to: to.id, dmg: 2, cmd: 0, slot: 1, ...extra }), { ok: true });
  };
  await open(a, b); await open(b, c); await open(c, a);
  await call(gm, 'admin:kick', { id: b.id });
  let st = await nextState(gm, (st) => st.players.length === 2);
  assert.deepEqual(st.attacks.map((x) => [x.from, x.to]), [[c.id, a.id]], 'attacker or defender removed');
  assert.deepEqual(await call(a.socket, 'player:block', { id: st.attacks[0].id, block: 2, blockCmd: 0 }), { ok: true });

  await open(a, c);
  await call(gm, 'admin:toLobby');
  st = await nextState(gm, (st) => st.phase === 'lobby');
  assert.deepEqual(st.attacks, []);

  await call(gm, 'admin:start');
  await open(a, c);
  const round = (await nextState(gm, (st) => st.attacks.length === 1)).round;
  await call(gm, 'admin:restart');
  st = await nextState(gm, (st) => st.round > round);
  assert.deepEqual(st.attacks, [], 'new game');

  await open(a, c);
  await call(gm, 'admin:settings', { parts: { attack: false } });
  st = await nextState(gm, (st) => !st.settings.parts.attack);
  assert.deepEqual(st.attacks, [], 'mode off');
  await call(gm, 'admin:settings', { parts: { attack: true } });

  await call(a.socket, 'player:partner', { on: true });
  await open(a, c, { slot: 2, cmd: 1 });
  await open(c, a);
  await call(a.socket, 'player:partner', { on: false });
  st = await nextState(gm, (st) => !st.players.find((p) => p.id === a.id).partner);
  assert.deepEqual(st.attacks.map((x) => [x.from, x.to, x.slot]), [[c.id, a.id, 1]], 'only slot 2 attacks of that player');

  await call(gm, 'admin:resetAll');
  st = await nextState(gm, (st) => st.players.length === 0);
  assert.deepEqual(st.attacks, []);
});

test('attack: eliminated players and a finished game take no part', async () => {
  const gm = await admin(srv);
  const [a, b, c] = await attackGame(gm, 3);
  const send = (from, to) => call(from.socket, 'player:attack', { to: to.id, dmg: 2, cmd: 0, slot: 1 });
  await call(gm, 'admin:life', { id: b.id, value: 1 });
  assert.deepEqual(await send(a, b), { ok: true });
  assert.deepEqual(await send(b, c), { ok: true });
  assert.deepEqual(await send(c, a), { ok: true });
  await nextState(gm, (st) => st.attacks.length === 3);
  // Another change brings the defender to 0: every attack by or on them is gone.
  await call(gm, 'admin:life', { id: b.id, delta: -1 });
  let st = await nextState(gm, (st) => st.players.find((p) => p.id === b.id).life === 0);
  assert.deepEqual(st.attacks.map((x) => [x.from, x.to]), [[c.id, a.id]]);
  assert.deepEqual(await send(a, b), { error: 'err.notPossible' }, 'attack on an eliminated player');
  assert.deepEqual(await send(b, a), { error: 'err.notPossible' }, 'attack by an eliminated player');
  // Answering the last attack ends the game: a winner, no attacks.
  await call(gm, 'admin:life', { id: a.id, value: 2 });
  assert.deepEqual(await call(a.socket, 'player:block', { id: st.attacks[0].id, block: 0, blockCmd: 0 }), { ok: true });
  assert.deepEqual(await send(c, a), { error: 'err.notPossible' }, 'the game has a winner');
  st = await nextState(gm, (st) => st.players.find((p) => p.id === a.id).life === 0);
  assert.deepEqual(st.attacks, []);
  assert.deepEqual(await send(a, c), { error: 'err.notPossible' });
});

test('attack: Two-Headed Giant: team mates cannot be attacked, shared life drops once', async () => {
  const gm = await admin(srv);
  await reset(gm);
  const [a, b, c, d] = await joinPlayers(srv, 4);
  for (const [p, team] of [[a, 1], [b, 1], [c, 2], [d, 2]]) await call(gm, 'admin:team', { id: p.id, team });
  await call(gm, 'admin:settings', { format: 'thg', parts: { attack: true, cmd: true } });
  await call(gm, 'admin:start');
  assert.deepEqual(await call(a.socket, 'player:attack', { to: b.id, dmg: 2, cmd: 0, slot: 1 }), { error: 'err.notPossible' });
  assert.deepEqual(await call(a.socket, 'player:attack', { to: c.id, dmg: 5, cmd: 2, slot: 1 }), { ok: true });
  let st = await nextState(gm, (st) => st.attacks.length === 1);
  await call(c.socket, 'player:block', { id: st.attacks[0].id, block: 1, blockCmd: 0 });
  st = await nextState(gm, (st) => st.attacks.length === 0);
  assert.deepEqual([playerIn(st, c.id).life, playerIn(st, d.id).life], [30 - 2 - 2, 30 - 2 - 2], 'once per team: normal 2, commander 2');
  assert.equal(playerIn(st, a.id).life, 30);
  await call(c.socket, 'player:undo');
  st = await nextState(gm, (st) => st.recent.length === 0);
  assert.deepEqual([playerIn(st, c.id).life, playerIn(st, d.id).life], [30, 30]);

  // Opponents who become team mates lose their open attack.
  assert.deepEqual(await call(a.socket, 'player:attack', { to: c.id, dmg: 2, cmd: 0, slot: 1 }), { ok: true });
  await nextState(gm, (st) => st.attacks.length === 1);
  await call(gm, 'admin:team', { id: c.id, team: 1 });
  st = await nextState(gm, (st) => playerIn(st, c.id).team === 1);
  assert.deepEqual(st.attacks, [], 'team change prunes');
  assert.deepEqual(await call(a.socket, 'player:attack', { to: c.id, dmg: 1, cmd: 0, slot: 1 }), { error: 'err.notPossible' });

  // Turning shared life on makes players of one team team mates.
  await call(gm, 'admin:settings', { sharedLife: false });
  await nextState(gm, (st) => !st.settings.sharedLife);
  assert.deepEqual(await call(a.socket, 'player:attack', { to: c.id, dmg: 2, cmd: 0, slot: 1 }), { ok: true });
  await nextState(gm, (st) => st.attacks.length === 1);
  await call(gm, 'admin:settings', { sharedLife: true });
  st = await nextState(gm, (st) => st.settings.sharedLife);
  assert.deepEqual(st.attacks, [], 'sharedLife on prunes');
});

test('attack button: off while three players share a device, the setting comes back afterwards', async () => {
  const gm = await admin(srv);
  await reset(gm);
  await call(gm, 'admin:settings', { parts: { attack: true } });
  const [a, b, c] = await joinPlayers(srv, 3);
  const at = (x, device) => call(x.socket, 'player:hello', { token: x.token, device });
  await call(gm, 'admin:start');
  await at(a, 'device-one'); await at(b, 'device-one'); await at(c, 'device-two');
  assert.deepEqual(await call(a.socket, 'player:attack', { to: b.id, dmg: 3, cmd: 0, slot: 1 }), { ok: true });
  let st = await nextState(gm, (s) => s.attacks.length === 1);
  assert.deepEqual([st.settings.parts.attack, st.attackLocked], [true, false], 'two players on a device');
  await at(c, 'device-one');
  st = await nextState(gm, (s) => s.attackLocked);
  assert.deepEqual([st.settings.parts.attack, st.attacks.length], [false, 0], 'open attacks go too');
  assert.ok(st.players.every((p) => !('device' in p)), 'the ids stay on the server');
  assert.deepEqual(await call(a.socket, 'player:attack', { to: b.id, dmg: 3, cmd: 0, slot: 1 }), { error: 'err.notPossible' });
  assert.deepEqual(await call(gm, 'admin:settings', { parts: { attack: true } }), { error: 'err.attackLocked' });
  await at(c, 'device-two');
  st = await nextState(gm, (s) => !s.attackLocked);
  assert.equal(st.settings.parts.attack, true, 'the setting was only set aside');
  // Without a usable id nobody is counted.
  for (const x of [a, b, c]) await at(x, { no: 'text' });
  assert.equal((await nextState(gm, () => true)).attackLocked, false);
});
