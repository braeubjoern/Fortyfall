// A guest who joins while a game runs waits for the next one: no seat and no place in the turn order, and a
// seat with the starting life as soon as the next game begins. Only the core, no server (as in next.test.js).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const VL = require('../public/rules.js');
const { COLORS, AVATARS } = require('./helpers');

process.env.STATE_FILE ||= path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-waiting-')), 'state.json');

const { store, newPlayer } = require('../server/state');
const core = require('../server/core/state');
const game = require('../server/core/game');
const view = require('../server/core/view');
const { connect } = require('../server/core/connect');
const { sockets } = require('../server/core/clients');
const { MAX_PLAYERS } = require('../server/core/limits');

// A fresh session plus fake io and sockets, like the setup() of core.test.js.
function setup(settings = {}) {
  sockets.clear();
  store.state = core.initialState(null);
  Object.assign(store.state.settings, { sharedLife: false, startingLife: 40, nextGame: false, ...settings });
  const all = [];
  const io = {
    emit: (ev, data) => all.forEach((s) => s.emit(ev, data)),
    to: (id) => ({ emit: (ev, data) => { const s = all.find((x) => x.id === id); if (s) s.emit(ev, data); } }),
  };
  const broadcast = () => { view.settle(); io.emit('state', view.gameView(0)); };
  function connectSocket(id) {
    const handlers = new Map();
    const sent = [];
    const socket = { id, data: {}, emit: (ev, data) => sent.push({ ev, data: data === undefined ? undefined : JSON.parse(JSON.stringify(data)) }) };
    all.push(socket);
    connect({ io, socket, on: (ev, fn) => handlers.set(ev, fn), broadcast });
    return { id, socket, handlers, sent };
  }
  // One event from a socket, the answer as it comes back through JSON.
  function ask(client, ev, data) {
    let out;
    client.handlers.get(ev)(data, (r) => { out = r; });
    return out === undefined ? undefined : JSON.parse(JSON.stringify(out));
  }
  return { connectSocket, ask };
}

// Two players in a running game; the guests of the tests join into it.
function running(settings = {}) {
  const t = setup(settings);
  store.state.players = ['Ada', 'Ben'].map((name, i) => newPlayer({ name, color: COLORS[i], avatar: AVATARS.ids[i], life: 40 }));
  assert.equal(game.startGame(), null);
  return t;
}

// A guest named Cid joins with the third colour and the third avatar.
const CID = { name: 'Cid', color: COLORS[2], avatar: AVATARS.ids[2] };

test('a guest who joins during a game waits instead of taking a seat', () => {
  const t = running();
  const c = t.connectSocket('s1');
  const r = t.ask(c, 'player:join', CID);
  assert.equal(r.ok, true);
  assert.equal(r.waiting, true);
  assert.equal(store.state.waiting.length, 1);
  assert.equal(store.state.players.length, 2);
  assert.equal(core.findWaiting(r.id).name, 'Cid');
  assert.equal(core.findPlayer(r.id), undefined);
  assert.ok(!store.state.turn.order.includes(r.id));
  // The view shows the guest, but without token, device or profile.
  const v = view.gameView(0);
  assert.equal(v.players.length, 2);
  assert.equal(v.waiting.length, 1);
  assert.equal(v.waiting[0].name, 'Cid');
  assert.equal(v.waiting[0].token, undefined);
  assert.equal(v.waiting[0].device, undefined);
  assert.equal(v.waiting[0].profile, undefined);
});

test('a join does not change the game that runs', () => {
  const t = running();
  const [a, b] = store.state.players;
  game.addLife(b, -40, a.id); // somebody won this game already
  const before = {
    phase: store.state.phase,
    round: store.state.round,
    start: store.state.startPlayerId,
    order: [...store.state.turn.order],
    winner: JSON.stringify(VL.winner(store.state)),
    life: store.state.players.map((p) => p.life),
  };
  const c = t.connectSocket('s1');
  t.ask(c, 'player:join', CID);
  assert.equal(store.state.phase, before.phase);
  assert.equal(store.state.round, before.round);
  assert.equal(store.state.startPlayerId, before.start);
  assert.deepEqual(store.state.turn.order, before.order);
  assert.equal(JSON.stringify(VL.winner(store.state)), before.winner);
  assert.deepEqual(store.state.players.map((p) => p.life), before.life);
  assert.ok(VL.winner(store.state));
});

test('a name, a colour and an avatar of a waiting guest are taken', () => {
  const t = running();
  const c = t.connectSocket('s1');
  const cid = t.ask(c, 'player:join', CID);
  assert.equal(cid.ok, true);
  // The colour of a player and the colour of a guest are both taken.
  assert.equal(t.ask(t.connectSocket('s2'), 'player:join', { ...CID, name: 'Dee' }).error, 'err.colorTaken');
  assert.equal(t.ask(t.connectSocket('s3'), 'player:join', { ...CID, name: 'Eve', color: COLORS[3] }).error, 'err.avatarTaken');
  // The same name gets a number behind it.
  const same = t.ask(t.connectSocket('s4'), 'player:join', { ...CID, name: 'Ada', color: COLORS[3], avatar: AVATARS.ids[3] });
  assert.equal(same.ok, true);
  assert.notEqual(core.findWaiting(same.id).name, 'Ada');
  assert.match(core.findWaiting(same.id).name, /^Ada/);
});

test('players and guests together never go above the limit', () => {
  const t = setup();
  store.state.players = ['Ada', 'Ben'].map((name, i) => newPlayer({ name, color: COLORS[i], avatar: AVATARS.ids[i], life: 40 }));
  assert.equal(game.startGame(), null);
  for (let i = 2; i < 7; i++) {
    store.state.players.push(newPlayer({ name: `P${i}`, color: COLORS[i], avatar: AVATARS.ids[i], life: 40 }));
  }
  const c = t.connectSocket('s1');
  assert.equal(t.ask(c, 'player:join', { ...CID, color: COLORS[7], avatar: AVATARS.ids[7] }).waiting, true); // the eighth one waits
  assert.equal(store.state.players.length + store.state.waiting.length, MAX_PLAYERS);
  const ninth = t.connectSocket('s2');
  const r = t.ask(ninth, 'player:join', { ...CID, name: 'Zoe', color: COLORS[8], avatar: AVATARS.ids[8] });
  assert.equal(r.error, 'err.maxPlayers');
  assert.equal(r.params.n, MAX_PLAYERS);
  assert.equal(store.state.players.length + store.state.waiting.length, MAX_PLAYERS);
});

test('a waiting guest cannot change its life', () => {
  const t = running();
  const c = t.connectSocket('s1');
  const r = t.ask(c, 'player:join', CID);
  const life = t.ask(c, 'player:life', { delta: 1 });
  assert.equal(life.error, 'err.notPossible');
  assert.equal(core.findWaiting(r.id).life, 40);
  assert.equal(store.state.players[0].life, 40);
});

test('a guest who leaves is gone from the waiting list', () => {
  const t = running();
  const c = t.connectSocket('s1');
  const r = t.ask(c, 'player:join', CID);
  assert.equal(t.ask(c, 'player:leave').ok, true);
  assert.equal(core.findWaiting(r.id), undefined);
  assert.equal(store.state.waiting.length, 0);
  assert.equal(store.state.players.length, 2);
});

test('the game master can kick a waiting guest', () => {
  const t = running();
  const admin = t.connectSocket('admin');
  admin.socket.data.isAdmin = true;
  const c = t.connectSocket('s1');
  const r = t.ask(c, 'player:join', CID);
  assert.deepEqual(t.ask(admin, 'admin:kick', { id: r.id }), { ok: true });
  assert.equal(store.state.waiting.length, 0);
  assert.equal(store.state.players.length, 2);
  assert.equal(t.ask(admin, 'admin:kick', { id: 'nope' }).error, 'err.playerNotFound');
});

test('the next game seats the guest with the starting life', () => {
  const t = running({ startingLife: 25 });
  const c = t.connectSocket('s1');
  const r = t.ask(c, 'player:join', CID);
  assert.equal(r.waiting, true);
  assert.equal(game.startGame(), null);
  assert.equal(store.state.phase, 'running');
  assert.equal(store.state.waiting.length, 0);
  assert.equal(store.state.players.length, 3);
  assert.equal(store.state.players[2].id, r.id);
  assert.equal(store.state.players[2].life, 25);
  // Now the table is in the lobby again: a new guest takes a seat at once.
  game.toLobby();
  const c2 = t.connectSocket('s2');
  const late = t.ask(c2, 'player:join', { ...CID, name: 'Eve', color: COLORS[3], avatar: AVATARS.ids[3] });
  assert.equal(late.ok, true);
  assert.equal(late.waiting, undefined);
  assert.equal(store.state.waiting.length, 0);
  assert.equal(store.state.players[store.state.players.length - 1].id, late.id);
  assert.equal(store.state.players[store.state.players.length - 1].life, 25);
});

test('toLobby seats the guest before the life is set again', () => {
  const t = running();
  game.addLife(store.state.players[1], -40, store.state.players[0].id);
  const c = t.connectSocket('s1');
  const r = t.ask(c, 'player:join', CID);
  game.toLobby();
  assert.equal(store.state.phase, 'lobby');
  assert.equal(store.state.waiting.length, 0);
  assert.equal(store.state.players.length, 3);
  assert.equal(store.state.players[2].id, r.id);
  assert.equal(store.state.players[2].life, 40);
  assert.equal(store.state.players[1].life, 40);
});

test('hello with the token of a waiting guest says that it waits', () => {
  const t = running();
  const c = t.connectSocket('s1');
  const r = t.ask(c, 'player:join', CID);
  const guest = t.connectSocket('s2');
  assert.deepEqual(t.ask(guest, 'player:hello', { token: r.token, device: 'device-0001' }), { ok: true, id: r.id, waiting: true });
  assert.equal(core.findWaiting(r.id).device, 'device-0001');
  // A player of this game and an unknown token, as before.
  const player = t.connectSocket('s3');
  assert.deepEqual(t.ask(player, 'player:hello', { token: store.state.players[0].token, device: 'device-0002' }), { ok: true, id: store.state.players[0].id });
  assert.deepEqual(t.ask(t.connectSocket('s4'), 'player:hello', { token: 'nope' }), { ok: false });
});