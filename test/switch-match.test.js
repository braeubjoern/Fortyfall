// The match switch (OPTIONS.bestOf): games won are counted per side, stored when the next game starts.
// Same setup as test/core.test.js: the core runs in its own vm context, without Node.js.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = process.env.FORTYFALL_ROOT || path.join(__dirname, '..');
const CORE = path.join(ROOT, 'server', 'core');
const SHARED = ['rules.js', 'i18n.js', 'avatars.js', 'themes.js'].map((f) => path.join(ROOT, 'public', f));

function createLoader() {
  const context = vm.createContext({ crypto: globalThis.crypto, console, setTimeout, clearTimeout });
  const cache = new Map();
  const allowed = (file) => file.startsWith(CORE + path.sep) || SHARED.includes(file);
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
  return { load: (rel) => load(path.resolve(ROOT, rel)) };
}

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

  const all = [];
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
  function ask(client, ev, data) {
    let out;
    client.handlers.get(ev)(data, (r) => {
      out = r;
    });
    return out === undefined ? undefined : JSON.parse(JSON.stringify(out));
  }
  const lastState = (client) => client.sent.filter((m) => m.ev === 'state').at(-1).data;
  return { loader, state, store: state.store, limits: loader.load('server/core/limits.js'), avatars: loader.load('public/avatars.js'), connectSocket, ask, lastState };
}

// The wins as plain objects (the core runs in another realm).
const winsOf = (g) => JSON.parse(JSON.stringify(g.store.state.match.wins));

// Two players, the admin, and helpers: a player's life goes to 0 by the player's own change (undo can take it back).
function table(bestOf) {
  const g = setup();
  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  const players = [0, 1].map((i) => {
    const c = g.connectSocket(`p${i}`);
    const r = g.ask(c, 'player:join', { name: `Player ${i + 1}`, color: g.limits.COLORS[i], avatar: g.avatars.ids[i] });
    return { ...c, playerId: r.id };
  });
  if (bestOf !== undefined) assert.equal(g.ask(gm, 'admin:settings', { opts: { bestOf } }).ok, true);
  const rules = g.loader.load('public/rules.js');
  const common = g.loader.load('public/common.js');
  const st = () => g.lastState(gm);
  // Out by the player's own steps, so that an undo can take the last one back.
  const kill = (c) => {
    for (;;) {
      const me = st().players.find((p) => p.id === c.playerId);
      if (me.life <= 0) break;
      assert.equal(g.ask(c, 'player:life', { delta: me.life >= 5 ? -5 : -1 }).ok, true);
    }
  };
  return { g, gm, players, rules, common, st, kill };
}

test('off: no wins are stored and nothing is shown', () => {
  const { g, gm, players, st, kill, common, rules } = table();
  assert.equal(g.ask(gm, 'admin:start').ok, true);
  kill(players[1]);
  assert.equal(g.ask(gm, 'admin:start').ok, true); // the game is over: the next start keeps nothing
  assert.deepEqual(winsOf(g), {});
  assert.equal(common.matchHtml(st()), '');
  assert.equal(rules.matchWinner(st()), null);
});

test('bestOf 3: the win counts live, undo takes it back, the next start stores it', () => {
  const { g, gm, players, st, kill, common, rules } = table(3);
  assert.equal(g.ask(gm, 'admin:start').ok, true);
  const p1key = players[0].playerId;
  kill(players[1]);
  // live: the running game's win counts, nothing is stored yet
  assert.equal(rules.matchWins(st(), rules.sides(st())[0]), 1);
  assert.deepEqual(winsOf(g), {});
  // undo of the losing life change: the win is gone again
  assert.equal(g.ask(players[1], 'player:undo').ok, true);
  assert.equal(rules.matchWins(st(), rules.sides(st())[0]), 0);
  kill(players[1]);
  // the next start stores the win
  assert.equal(g.ask(gm, 'admin:start').ok, true);
  assert.deepEqual(winsOf(g), { [p1key]: 1 });
});

test('a decided match starts again with the next start; teams count per team', () => {
  const { g, gm, players, st, kill, rules } = table(3);
  assert.equal(g.ask(gm, 'admin:start').ok, true);
  kill(players[1]);
  assert.equal(g.ask(gm, 'admin:start').ok, true); // game 1 stored
  kill(players[1]);
  // game 2 won: the match is decided now, while game 2 is still running
  assert.equal(rules.matchWinner(st()).players[0].id, players[0].playerId);
  assert.equal(g.ask(gm, 'admin:start').ok, true);
  assert.deepEqual(winsOf(g), {}); // the decided match is over, a new one begins

  // teams: a team change ends the match's wins, and the team keeps its wins
  assert.equal(g.ask(gm, 'admin:team', { id: players[0].playerId, team: 1 }).ok, true);
  assert.equal(g.ask(gm, 'admin:team', { id: players[1].playerId, team: 2 }).ok, true);
  kill(players[1]);
  assert.equal(g.ask(gm, 'admin:toLobby').ok, true); // the game over counts, its team is 't1'
  assert.deepEqual(winsOf(g), { t1: 1 });
  assert.equal(g.ask(gm, 'admin:team', { id: players[0].playerId, team: 2 }).ok, true);
  assert.deepEqual(winsOf(g), {});
});

test('a removed player takes their key with them', () => {
  const { g, gm, players, st, kill } = table(3);
  assert.equal(g.ask(gm, 'admin:start').ok, true);
  kill(players[1]);
  assert.equal(g.ask(gm, 'admin:toLobby').ok, true);
  assert.deepEqual(winsOf(g), { [players[0].playerId]: 1 });
  assert.equal(g.ask(gm, 'admin:kick', { id: players[0].playerId }).ok, true);
  assert.deepEqual(winsOf(g), {});
});
