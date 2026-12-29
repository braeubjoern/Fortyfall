// The game core runs without Node.js (server/core/, see docs/development.md): it is loaded in a vm
// context that has only Web Crypto, console and timers. The loader refuses every module outside the
// core and the shared files in public/, so a Node feature in the core fails here.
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

function coreFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) return coreFiles(file);
    return e.name.endsWith('.js') ? [file] : [];
  });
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

// Joins eight players (all colours and avatars differ) and returns them with their tokens.
function joinEight(g) {
  const colors = g.limits.COLORS;
  return Array.from({ length: 8 }, (_, i) => {
    const client = g.connectSocket(`p${i}`);
    const r = g.ask(client, 'player:join', { name: `Player ${i + 1}`, color: colors[i], avatar: g.avatars.ids[i] });
    assert.equal(r.ok, true);
    return { ...client, playerId: r.id, token: r.token };
  });
}

// Life 3 with commander damage counted; steps 1 and 5 so a tap of 5 is a life button.
function startGame(g, extra = {}) {
  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  const players = joinEight(g);
  assert.deepEqual(g.ask(gm, 'admin:settings', { startingLife: 3, cmdAffectsLife: true, steps: [1, 5], ...extra }), { ok: true });
  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });
  return { gm, players };
}
// The live state, not the last broadcast: a direct call of the core sends nothing.
const meIn = (g, p) => g.store.state.players.find((x) => x.id === p.playerId);
const coreOf = (g, rel) => g.loader.load(rel);

test('belowZero on (default): life goes below 0 as before', () => {
  const g = setup();
  const { players: [p1] } = startGame(g);
  assert.equal(g.ask(p1, 'player:life', { delta: -5 }).error, undefined);
  assert.equal(meIn(g, p1).life, -2);
});

test('belowZero off: life stops at 0, and switching it off lifts players below 0 without a recorded change', () => {
  const g = setup();
  const { gm, players: [p1, p2] } = startGame(g, { opts: { belowZero: false } });
  assert.equal(g.ask(p1, 'player:life', { delta: -5 }).error, undefined);
  assert.equal(meIn(g, p1).life, 0, 'stops at 0');
  // Switched back on, then off again while p2 is below 0.
  assert.equal(g.ask(gm, 'admin:settings', { opts: { belowZero: true } }).ok, true);
  assert.equal(g.ask(p2, 'player:life', { delta: -5 }).error, undefined);
  assert.equal(meIn(g, p2).life, -2);
  const recentBefore = g.store.state.recent.length;
  assert.deepEqual(g.ask(gm, 'admin:settings', { opts: { belowZero: false } }), { ok: true });
  assert.equal(meIn(g, p2).life, 0, 'lifted to 0');
  assert.equal(g.store.state.recent.length, recentBefore, 'no change recorded for the lift');
});

test('undo of commander damage that took life at 0 gives back only the life taken', () => {
  const g = setup();
  const { players: [p1, p2] } = startGame(g, { opts: { belowZero: false } });
  const game = coreOf(g, 'server/core/game.js');
  const recent = coreOf(g, 'server/core/recent.js');
  assert.equal(meIn(g, p1).life, 3);
  game.changeCmd(meIn(g, p1), p2.playerId, 5, 1, p1.playerId);
  assert.equal(meIn(g, p1).life, 0, 'life 3 taken down to 0');
  assert.equal(g.store.state.recent.at(-1).lost, 3, 'lost recorded: the life really taken');
  assert.equal(recent.undo(p1.playerId), true);
  assert.equal(meIn(g, p1).life, 3, 'undo gives back 3, not 5');
  assert.equal(meIn(g, p1).cmd[p2.playerId], undefined, 'the commander damage is gone');
});

test('undo of merged commander taps gives back the life taken in all of them', () => {
  const g = setup();
  const { players: [p1, p2] } = startGame(g, { opts: { belowZero: false } });
  for (let i = 0; i < 5; i++) assert.equal(g.ask(p1, 'player:cmd', { fromId: p2.playerId, delta: 1 }).error, undefined);
  assert.equal(meIn(g, p1).life, 0);
  const entry = g.store.state.recent.at(-1);
  assert.equal(entry.delta, 5, 'taps merged, delta summed');
  assert.equal(entry.lost, 3, 'lost summed too');
  assert.equal(g.ask(p1, 'player:undo').error, undefined);
  assert.equal(meIn(g, p1).life, 3);
  assert.equal(meIn(g, p1).cmd[p2.playerId], undefined);
});
