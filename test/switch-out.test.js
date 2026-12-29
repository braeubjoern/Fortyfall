// The out-after-confirm switch (VL.OPTIONS.confirmOut): a player who would be out is out only once they confirm it.
// Runs in the same sealed core as core.test.js, with the setup of that file.
'use strict';


const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// keeps the old name: VIBELIFE_ROOT is the variable the tests read
const ROOT = process.env.VIBELIFE_ROOT || path.join(__dirname, '..');
const CORE = path.join(ROOT, 'server', 'core');
const SHARED = ['rules.js', 'i18n.js', 'avatars.js', 'themes.js'].map((f) => path.join(ROOT, 'public', f));

// A new context per use: its own modules, state and clock.
function createLoader() {
  const context = vm.createContext({ crypto: globalThis.crypto, console, setTimeout, clearTimeout });
  const cache = new Map();
  const allowed = (file) => file.startsWith(CORE + path.sep) || SHARED.includes(file);

  // require as seen by a module in dir: relative paths only, and only to allowed files.
  function requireFrom(dir) {
    return (id) => {
      if (typeof id !== 'string' || !id.startsWith('.')) throw new Error(`core test: "${id}" is not allowed in the core`);
      let file = path.resolve(dir, id);
      if (!file.endsWith('.js')) file += '.js';
      if (!allowed(file)) throw new Error(`core test: "${id}" is outside the core`);
      return load(file);
    };
  }

  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const code = fs.readFileSync(file, 'utf8');
    const fn = vm.runInContext(`(function (module, exports, require) {${code}\n})`, context, { filename: file });
    fn(module, module.exports, requireFrom(path.dirname(file)));
    return module.exports;
  }

  return { load: (rel) => load(path.resolve(ROOT, rel)), require: requireFrom(CORE) };
}

// The game modes as the server reads them from gamemodes/.
const MODE_FILES = fs.readdirSync(path.join(ROOT, 'gamemodes')).filter((f) => f.endsWith('.json')).map((file) => ({
  file,
  read: () => fs.readFileSync(path.join(ROOT, 'gamemodes', file), 'utf8'),
}));

// A host with one fresh session: fake io and sockets, connect() for each socket.
function setup() {
  const loader = createLoader();
  const host = loader.load('server/core/host.js');
  host.version = '0.0.0-core-test';
  const warnings = [];
  host.formats = loader.load('server/core/gamemodes.js').buildFormats(MODE_FILES, (w) => warnings.push(w));
  const state = loader.load('server/core/state.js');
  state.store.state = state.initialState(null);
  const { connect } = loader.load('server/core/connect.js');
  const view = loader.load('server/core/view.js');

  const all = []; // every connected socket, as Socket.IO would reach them
  const io = {
    emit: (ev, data) => all.forEach((s) => s.emit(ev, data)),
    to: (id) => ({ emit: (ev, data) => all.find((s) => s.id === id).emit(ev, data) }),
  };
  const broadcast = () => {
    view.settle();
    io.emit('state', view.gameView(0));
  };
  function connectSocket(id) {
    const handlers = new Map();
    const sent = [];
    const socket = {
      id,
      data: {},
      emit: (ev, data) => sent.push({ ev, data: data === undefined ? undefined : JSON.parse(JSON.stringify(data)) }),
    };
    all.push(socket);
    connect({ io, socket, on: (ev, fn) => handlers.set(ev, fn), broadcast });
    return { id, socket, handlers, sent };
  }
  // Calls an event handler and returns what it acknowledged (the handlers answer at once). The answer is
  // copied as JSON: objects of the core come from another realm and have other prototypes.
  function ask(client, ev, data) {
    let out;
    client.handlers.get(ev)(data, (r) => {
      out = r;
    });
    return out === undefined ? undefined : JSON.parse(JSON.stringify(out));
  }
  const lastState = (client) => client.sent.filter((m) => m.ev === 'state').at(-1).data;

  return {
    loader, warnings, state, store: state.store, initialState: state.initialState, completeState: state.completeState,
    limits: loader.load('server/core/limits.js'), avatars: loader.load('public/avatars.js'),
    connectSocket, ask, lastState,
  };
}

// Two players, or two teams of two with shared life, in a running game.
function start(opts, { teams = false } = {}) {
  const g = setup();
  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  const players = Array.from({ length: teams ? 4 : 2 }, (_, i) => {
    const client = g.connectSocket(`p${i}`);
    const r = g.ask(client, 'player:join', { name: `Player ${i + 1}`, color: g.limits.COLORS[i], avatar: g.avatars.ids[i] });
    return { ...client, playerId: r.id };
  });
  assert.equal(g.ask(gm, 'admin:settings', { opts, sharedLife: teams }).ok, true);
  if (teams) {
    [1, 1, 2, 2].forEach((team, i) => g.ask(gm, 'admin:team', { id: players[i].playerId, team }));
  }
  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });
  const R = g.loader.load('public/rules.js');
  const pl = (c) => g.store.state.players.find((p) => p.id === c.playerId);
  return { g, gm, players, R, pl, state: () => g.store.state };
}

test('option off: 0 life is out at once, as before', () => {
  const { g, gm, players, R, pl, state } = start({});
  assert.deepEqual(g.ask(gm, 'admin:life', { id: players[0].playerId, value: 0 }), { ok: true });
  assert.equal(R.isDead(pl(players[0]), state()), true);
  assert.equal(R.outOpen(pl(players[0]), state()), false);
  assert.equal(g.ask(players[0], 'player:out', { on: true }).error, 'err.notPossible', 'nothing to confirm');
});

test('option on: 0 life is not out until the player confirms it, then out and the game can be won', () => {
  const { g, gm, players, R, pl, state } = start({ confirmOut: true });
  const [p1, p2] = players;
  g.ask(gm, 'admin:life', { id: p1.playerId, value: 0 });
  assert.equal(R.wouldLose(pl(p1), state()), true);
  assert.equal(R.isDead(pl(p1), state()), false, 'not out yet');
  assert.equal(R.outOpen(pl(p1), state()), true);
  assert.equal(R.winner(state()), null, 'no winner before the confirmation');
  assert.deepEqual(g.ask(p1, 'player:out', { on: true }), { ok: true });
  assert.equal(pl(p1).out, true);
  assert.equal(R.isDead(pl(p1), state()), true);
  assert.equal(R.outOpen(pl(p1), state()), false);
  assert.equal(R.winner(state()).players[0].id, p2.playerId, 'the other player wins');
  assert.equal(g.ask(p1, 'player:out', { on: true }).error, 'err.notPossible', 'out already');
});

test('option on: taking the confirmed out back, and an undo, bring the player back in', () => {
  const { g, players, R, pl, state } = start({ confirmOut: true });
  const p1 = players[0];
  for (let i = 0; i < 8; i++) g.ask(p1, 'player:life', { delta: -5 }); // 40 down to 0, by the player's own steps
  g.ask(p1, 'player:out', { on: true });
  assert.equal(pl(p1).out, true);
  assert.deepEqual(g.ask(p1, 'player:undo'), { ok: true }, 'the last step is undone');
  assert.ok(pl(p1).life > 0, 'life is back above 0');
  assert.equal(pl(p1).out, false, 'no longer out, so the confirmation is gone');
  assert.equal(R.isDead(pl(p1), state()), false);
  assert.equal(R.outOpen(pl(p1), state()), false, 'above 0 there is nothing to confirm');
});

test('option on, shared life: a team is out together, once one player confirms', () => {
  const { g, gm, players, R, pl, state } = start({ confirmOut: true }, { teams: true });
  const [a, b, c] = players;
  g.ask(gm, 'admin:life', { id: a.playerId, value: 0 }); // the team life follows
  assert.equal(R.outOpen(pl(a), state()), true);
  assert.equal(R.outOpen(pl(b), state()), true);
  assert.equal(R.isDead(pl(b), state()), false);
  assert.deepEqual(g.ask(b, 'player:out', { on: true }), { ok: true });
  assert.equal(pl(a).out, true, 'the team mate is out too');
  assert.equal(R.isDead(pl(a), state()), true);
  assert.equal(R.winner(state()).players.some((q) => q.id === c.playerId), true, 'the other team wins');
});

test('option on: conceding is still immediate, without a confirmation', () => {
  const { g, gm, players, R, pl, state } = start({ confirmOut: true });
  const p1 = players[0];
  g.ask(gm, 'admin:life', { id: p1.playerId, value: 0 });
  assert.equal(R.concedeState(pl(p1), state()), 'on');
  assert.deepEqual(g.ask(p1, 'player:concede', { on: true }), { ok: true });
  assert.equal(R.isDead(pl(p1), state()), true);
  assert.equal(R.outOpen(pl(p1), state()), false);
});
