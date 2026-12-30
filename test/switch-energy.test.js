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
// Arrays of the core come from another realm: compare them as plain JSON.
const plain = (x) => JSON.parse(JSON.stringify(x));

// The energy and experience switches: fixed counters per player, like poison.
// The energy and experience switches: fixed counters per player, like poison.
test('energy and experience are off by default: the events are refused and no row shows', () => {
  const g = setup();
  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  const [p1] = joinEight(g);
  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });
  assert.equal(g.ask(p1, 'player:energy', { delta: 1 }).error, 'err.partOff');
  assert.equal(g.ask(p1, 'player:experience', { delta: 1 }).error, 'err.partOff');
  assert.equal(g.ask(gm, 'admin:energy', { id: p1.playerId, delta: 1 }).error, 'err.partOff');
  const VL = g.loader.load('public/rules.js');
  const me = g.store.state.players.find((p) => p.id === p1.playerId);
  assert.deepEqual(plain(VL.counterRows(g.store.state, me).map((r) => r.kind)), ['poison', 'tax'], 'no energy or experience row');
});

test('energy: +1 and -1 step, never below 0, undo, and the GM can change it', () => {
  const g = setup();
  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  const [p1] = joinEight(g);
  assert.deepEqual(g.ask(gm, 'admin:settings', { parts: { energy: true } }), { ok: true });
  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });
  const me = () => g.store.state.players.find((p) => p.id === p1.playerId);
  assert.equal(g.ask(p1, 'player:energy', { delta: 2 }).error, 'err.notPossible', 'only steps of 1');
  assert.equal(g.ask(p1, 'player:energy', { delta: -1 }).error, undefined);
  assert.equal(me().energy, 0, 'never below 0');
  assert.equal(g.ask(p1, 'player:energy', { delta: 1 }).error, undefined);
  assert.equal(me().energy, 1);
  assert.deepEqual(g.ask(p1, 'player:undo'), { ok: true });
  assert.equal(me().energy, 0, 'undo takes the +1 back');
  assert.equal(g.ask(p1, 'player:energy', { delta: 1 }).error, undefined);
  assert.equal(g.ask(gm, 'admin:energy', { id: p1.playerId, delta: 3 }).error, undefined);
  assert.equal(me().energy, 4, 'the admin event works');
});

test('experience and own counters: the row sits after tax and before own counters', () => {
  const g = setup();
  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  const [p1] = joinEight(g);
  assert.deepEqual(g.ask(gm, 'admin:settings', { parts: { energy: true, experience: true } }), { ok: true });
  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });
  assert.equal(g.ask(p1, 'player:experience', { delta: 1 }).error, undefined);
  const VL = g.loader.load('public/rules.js');
  const me = g.store.state.players.find((p) => p.id === p1.playerId);
  me.counters = [{ id: 'c1', name: 'Clues', value: 2 }];
  const rows = VL.counterRows(g.store.state, me).map((r) => [r.kind, r.value]);
  assert.deepEqual(plain(rows), [['poison', 0], ['tax', 0], ['energy', 0], ['experience', 1], ['ctr', 2]]);
});

test('a new game resets energy and experience to 0, and an old change cannot be undone', () => {
  const g = setup();
  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  const [p1] = joinEight(g);
  assert.deepEqual(g.ask(gm, 'admin:settings', { parts: { energy: true, experience: true } }), { ok: true });
  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });
  g.ask(p1, 'player:energy', { delta: 1 });
  g.ask(p1, 'player:experience', { delta: 1 });
  const me = () => g.store.state.players.find((p) => p.id === p1.playerId);
  assert.deepEqual(g.ask(gm, 'admin:restart'), { ok: true });
  assert.equal(me().energy, 0);
  assert.equal(me().experience, 0);
  g.ask(p1, 'player:undo');
  assert.equal(me().energy, 0, 'the reset cleared the history');
  assert.equal(me().experience, 0);
});
