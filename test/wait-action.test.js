// Console actions that wait for the return to the table (server/core/waiting.js):
// dice, drawing the starting player and a new game wait while the game master also
// plays on this device and no dashboard is connected, and run when a player page
// or a dashboard is back.
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { call, nextState, admin, joinPlayers, startServer, AVATARS } = require('./helpers');
const { startCore } = require('./core-host');
const waiting = require('../server/core/waiting');

waiting.waitMs = 25; // in this process (the core below); a real server keeps 600 ms
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let srv, gm;
beforeEach(async () => {
  srv = startCore();
  gm = await admin(srv);
  await call(gm, 'admin:resetAll');
  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:settings', { format: 'commander', cmdAffectsLife: true, startMode: 'auto', turnTimer: null, animations: false, parts: { attack: false, dice: true } });
});

// The player page tells the server whether it is shown (below the console: not shown).
const tellShown = (p, shown) => call(p.socket, 'player:shown', { shown });

// The player page of this device comes back: a new connection with the same login, shown again.
async function reconnect(p) {
  p.socket.close();
  const s = await srv.connect();
  assert.deepEqual(await call(s, 'player:hello', { token: p.token }), { ok: true, id: p.id });
  const back = { ...p, socket: s };
  await tellShown(back, true);
  return back;
}

test('dice: waits without a result, runs when the player page is back', async () => {
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  await tellShown(a, false); // the console is above this page: connected, but not shown
  assert.deepEqual(await call(gm, 'admin:roll', { kind: 'd20', tokens: [a.token] }), { ok: true });
  let st = await nextState(gm, (s) => s.waitingAction);
  assert.deepEqual(st.waitingAction, { kind: 'roll', dice: 'd20' });
  assert.equal(st.roll, null, 'the result is drawn only when it runs');
  assert.equal('waitingAction' in a.socket.last, false, 'the players\' state does not show it');
  // Only one action at a time, without replace refused.
  assert.deepEqual(await call(gm, 'admin:roll', { kind: 'd6' }), { error: 'err.actionWaiting' });
  // The players' own dice are not affected.
  assert.deepEqual(await call(b.socket, 'player:roll', { kind: 'd6' }), { ok: true });
  st = await nextState(gm, (s) => s.roll && s.roll.by === b.id);
  assert.deepEqual(st.waitingAction, { kind: 'roll', dice: 'd20' }, 'still waiting');
  await reconnect(a);
  st = await nextState(gm, (s) => s.roll && s.roll.by === 'gm' && s.roll.kind === 'd20');
  assert.equal(st.waitingAction, null);
  assert.ok(Number.isInteger(st.roll.result) && st.roll.result >= 1 && st.roll.result <= 20);
});

test('waiting: replace drops the earlier one, cancel drops it without a result', async () => {
  const [a] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  await tellShown(a, false);
  await call(gm, 'admin:roll', { kind: 'd20', tokens: [a.token] });
  assert.deepEqual(await call(gm, 'admin:roll', { kind: 'd6', tokens: [a.token], replace: true }), { ok: true });
  let st = await nextState(gm, (s) => s.waitingAction && s.waitingAction.dice === 'd6');
  assert.deepEqual(st.waitingAction, { kind: 'roll', dice: 'd6' }, 'the new one waits instead');
  assert.deepEqual(await call(gm, 'admin:cancelWaiting', {}), { ok: true });
  st = await nextState(gm, (s) => s.waitingAction === null);
  assert.equal(st.roll, null, 'nothing was rolled');
  // Replaced by an action that runs at once (no tokens of this device).
  await call(gm, 'admin:roll', { kind: 'd20', tokens: [a.token] });
  assert.deepEqual(await call(gm, 'admin:roll', { kind: 'coin', replace: true }), { ok: true });
  st = await nextState(gm, (s) => s.roll && s.roll.kind === 'coin');
  assert.equal(st.waitingAction, null);
});

test('drawing the starting player again waits for the return', async () => {
  const [a] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  const before = await nextState(gm, (s) => !!s.startPlayerId);
  await tellShown(a, false);
  assert.deepEqual(await call(gm, 'admin:rerollStart', { tokens: [a.token] }), { ok: true });
  let st = await nextState(gm, (s) => s.waitingAction);
  assert.deepEqual(st.waitingAction, { kind: 'rerollStart' });
  await sleep(80);
  assert.equal(gm.last.round, before.round, 'not drawn yet');
  assert.equal(gm.last.startPlayerId, before.startPlayerId);
  await reconnect(a);
  st = await nextState(gm, (s) => s.round > before.round && s.waitingAction === null);
  assert.ok(st.startPlayerId, 'drawn when it ran');
  assert.equal(st.startRoll, null);
});

test('a new game waits only when the server draws the start and no timer needs seats', async () => {
  const [a] = await joinPlayers(srv, 2);
  await tellShown(a, false);
  assert.deepEqual(await call(gm, 'admin:start', { tokens: [a.token] }), { ok: true });
  let st = await nextState(gm, (s) => s.waitingAction);
  assert.deepEqual(st.waitingAction, { kind: 'start' });
  assert.equal(st.phase, 'lobby', 'not started yet');
  await reconnect(a);
  st = await nextState(gm, (s) => s.phase === 'running' && s.waitingAction === null);
  assert.ok(st.startPlayerId);
  // With a turn timer the seats are the game master's: the start runs at once.
  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:settings', { turnTimer: 60 });
  await call(gm, 'admin:start', { tokens: [a.token] });
  st = await nextState(gm, (s) => s.phase === 'running');
  assert.equal(st.waitingAction, null);
  // The players roll for the start themselves: also at once.
  await call(gm, 'admin:toLobby');
  await call(gm, 'admin:settings', { turnTimer: null, startMode: 'roll' });
  await call(gm, 'admin:start', { tokens: [a.token] });
  st = await nextState(gm, (s) => s.phase === 'running' && s.startRoll);
  assert.equal(st.waitingAction, null);
});

test('waiting: dropped by the lobby, dice off and all its players removed', async () => {
  const [a] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  await tellShown(a, false);
  const roll = () => call(gm, 'admin:roll', { kind: 'd20', tokens: [a.token] });
  await roll();
  await call(gm, 'admin:settings', { parts: { dice: false } });
  let st = await nextState(gm, (s) => s.waitingAction === null);
  assert.equal(st.roll, null, 'dice off: dropped, not rolled');
  await call(gm, 'admin:settings', { parts: { dice: true } });
  await roll();
  await call(gm, 'admin:toLobby');
  st = await nextState(gm, (s) => s.phase === 'lobby' && s.waitingAction === null);
  const back = await reconnect(a);
  await sleep(80);
  assert.equal(gm.last.roll, null, 'the lobby took it away for good');
  await call(gm, 'admin:start');
  await tellShown(back, false);
  await roll();
  await call(gm, 'admin:kick', { id: a.id });
  st = await nextState(gm, (s) => s.waitingAction === null && !s.players.some((p) => p.id === a.id));
  assert.equal(st.roll, null, 'its player is gone: dropped');
});

test('waiting: a new session drops it', async () => {
  const [a] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  await tellShown(a, false);
  await call(gm, 'admin:roll', { kind: 'd20', tokens: [a.token] });
  assert.deepEqual((await nextState(gm, (s) => s.waitingAction)).waitingAction, { kind: 'roll', dice: 'd20' });
  await call(gm, 'admin:resetAll');
  const st = await nextState(gm, (s) => s.waitingAction === null);
  assert.equal(st.players.length, 0);
});

test('shown: a connected but hidden page waits; shown again it runs once; invalid values are ignored', async () => {
  const [a] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  await tellShown(a, false);
  await call(gm, 'admin:roll', { kind: 'd20', tokens: [a.token] });
  let st = await nextState(gm, (s) => s.waitingAction);
  assert.deepEqual(st.waitingAction, { kind: 'roll', dice: 'd20' });
  for (const shown of ['yes', 1, 0, null]) await call(a.socket, 'player:shown', { shown });
  await call(a.socket, 'player:shown', {});
  await sleep(80);
  assert.deepEqual(gm.last.waitingAction, { kind: 'roll', dice: 'd20' }, 'invalid values change nothing');
  assert.equal(gm.last.roll, null);
  await tellShown(a, true);
  st = await nextState(gm, (s) => s.roll && s.roll.by === 'gm');
  const id = st.roll.id;
  await sleep(80);
  assert.equal(gm.last.roll.id, id, 'it ran once');
  assert.equal(gm.last.waitingAction, null);
});

test('shown: a page already shown, or one that never tells, runs at once', async () => {
  const [a, b] = await joinPlayers(srv, 2);
  await call(gm, 'admin:start');
  // a never sent player:shown: connected counts as shown.
  assert.deepEqual(await call(gm, 'admin:roll', { kind: 'd20', tokens: [a.token] }), { ok: true });
  let st = await nextState(gm, (s) => s.roll && s.roll.by === 'gm' && s.roll.kind === 'd20');
  assert.equal(st.waitingAction, null, 'nothing waited');
  await tellShown(b, true);
  await call(gm, 'admin:roll', { kind: 'd6', tokens: [b.token] });
  st = await nextState(gm, (s) => s.roll && s.roll.kind === 'd6');
  assert.equal(st.waitingAction, null, 'shown right away: nothing waited either');
});

test('the phone app host sends waitingAction only to consoles', async () => {
  waiting.drop();
  const fs = require('fs');
  const path = require('path');
  const { createHub } = require('../mobile/host/hub');
  const { createHostApp } = require('../mobile/host/app');
  const modes = fs.readdirSync(path.join(__dirname, '..', 'gamemodes')).filter((f) => f.endsWith('.json')).sort()
    .map((file) => ({ file, read: () => fs.readFileSync(path.join(__dirname, '..', 'gamemodes', file), 'utf8') }));
  const sent = new Map();
  const hub = createHub({
    send: (id, text) => { if (!sent.has(id)) sent.set(id, []); sent.get(id).push(JSON.parse(text)); },
    close: () => {}, onError: () => {},
  });
  const app = createHostApp({ hub, storage: { read: async () => null, write: async () => {} }, version: 'test', modes, joinUrl: () => '', qrSvg: async () => '', language: 'en' });
  await app.start();
  const connect = (id) => {
    hub.open(id, { local: true });
    const received = sent.get(id) || [];
    let n = 0;
    return {
      received,
      ask: async (event, data) => {
        n += 1;
        hub.message(id, JSON.stringify(['e', event, data === undefined ? null : data, n]));
        const a = received.find((m) => m[0] === 'a' && m[1] === n);
        return a && a[2];
      },
    };
  };
  const lastState = (c) => c.received.filter((m) => m[0] === 'e' && m[1] === 'state').at(-1)[2];
  const until = async (pred) => { for (let i = 0; i < 200 && !pred(); i++) await sleep(10); assert.ok(pred(), 'state arrived'); };
  try {
    const gmC = connect('gm');
    assert.equal((await gmC.ask('admin:auth', { pin: 'x' })).ok, true);
    const pC = connect('p1');
    const join = await pC.ask('player:join', { name: 'A', color: 'red', avatar: AVATARS.ids[0] });
    assert.equal(join.ok, true, JSON.stringify(join));
    await pC.ask('player:shown', { shown: false });
    assert.equal((await gmC.ask('admin:start', {})).ok, true);
    assert.equal((await gmC.ask('admin:roll', { kind: 'd20', tokens: [join.token] })).ok, true);
    assert.deepEqual(lastState(gmC).waitingAction, { kind: 'roll', dice: 'd20' }, 'the console sees the waiting action');
    assert.equal('waitingAction' in lastState(pC), false, 'the player page does not');
    await pC.ask('player:shown', { shown: true });
    await until(() => lastState(gmC).roll && lastState(gmC).roll.by === 'gm');
    assert.equal(lastState(gmC).waitingAction, null);
    assert.equal('waitingAction' in lastState(pC), false);
  } finally {
    hub.closed('gm');
    hub.closed('p1');
    await app.flush();
  }
});

test('on a real server a connecting dashboard runs the waiting dice', async () => {
  const real = await startServer();
  try {
    const gm2 = await admin(real);
    await call(gm2, 'admin:settings', { startMode: 'auto', turnTimer: null, animations: false, parts: { attack: false } });
    const ps = await joinPlayers(real, 2);
    await call(gm2, 'admin:start');
    await tellShown(ps[0], false);
    assert.deepEqual(await call(gm2, 'admin:roll', { kind: 'd20', tokens: [ps[0].token] }), { ok: true });
    let st = await nextState(gm2, (s) => s.waitingAction);
    assert.deepEqual(st.waitingAction, { kind: 'roll', dice: 'd20' });
    assert.equal(st.displays, 0);
    assert.equal('waitingAction' in ps[0].socket.last, false, 'the players\' state does not show it');
    const dash = await real.connect();
    dash.emit('display:hello');
    st = await nextState(gm2, (s) => s.roll && s.roll.by === 'gm' && s.waitingAction === null);
    assert.ok(st.displays > 0, 'the dashboard is connected');
    assert.equal(st.roll.kind, 'd20');
  } finally {
    await real.stop();
  }
});
