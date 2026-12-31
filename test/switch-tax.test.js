// The commander tax step is a game option (taxStep): the buttons, the events and the core follow it.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = process.env.FORTYFALL_ROOT || path.join(__dirname, '..');
const CORE = path.join(ROOT, 'server', 'core');
const SHARED = ['rules.js', 'i18n.js', 'avatars.js', 'themes.js'].map((f) => path.join(ROOT, 'public', f));

// A new context per use: its own modules, state and clock.
function createLoader() {
  const context = vm.createContext({ crypto: globalThis.crypto, console, setTimeout, clearTimeout });
  const cache = new Map();
  const allowed = (file) => file.startsWith(CORE + path.sep) || SHARED.includes(file);

  function requireFrom(dir) {
    return (id) => {
      if (typeof id !== 'string' || !id.startsWith('.')) throw new Error(`switch test: "${id}" is not allowed in the core`);
      let file = path.resolve(dir, id);
      if (!file.endsWith('.js')) file += '.js';
      if (!allowed(file)) throw new Error(`switch test: "${id}" is outside the core`);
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
  return {
    loader, warnings, store: state.store, state, limits: loader.load('server/core/limits.js'),
    avatars: loader.load('public/avatars.js'), connectSocket, ask,
  };
}

// Eight players joined, the game started. taxStep (optional) is set as the game master's option.
function runningGame(taxStep) {
  const g = setup();
  const colors = g.limits.COLORS;
  const players = Array.from({ length: 8 }, (_, i) => {
    const client = g.connectSocket(`p${i}`);
    const r = g.ask(client, 'player:join', { name: `Player ${i + 1}`, color: colors[i], avatar: g.avatars.ids[i] });
    assert.equal(r.ok, true);
    return { ...client, playerId: r.id };
  });
  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });
  if (taxStep !== undefined) {
    g.store.state.settings.opts = { ...g.store.state.settings.opts, taxStep };
  }
  const me = players[0];
  const pState = () => g.store.state.players.find((p) => p.id === me.playerId);
  return { g, rules: g.loader.load('public/rules.js'), me, pState };
}

test('the tax buttons step 2 by default, the other counters 1', () => {
  const { g, rules, pState } = runningGame();
  assert.equal(rules.stepOf(g.store.state, 'tax'), 2);
  assert.equal(rules.stepOf(g.store.state, 'poison'), 1);
  const rows = rules.counterRows(g.store.state, pState());
  const tax = rows.find((r) => r.kind === 'tax');
  assert.equal(tax.step, 2);
  assert.equal(rows.find((r) => r.kind === 'poison').step, 1);
});

test('the default step is what the tax event takes: 2 yes, 1 and 3 no, undo gives 0 back', () => {
  const { g, me, pState } = runningGame();
  assert.deepEqual(g.ask(me, 'player:tax', { slot: 1, delta: 2 }), { ok: true });
  assert.equal(pState().tax[0], 2);
  assert.deepEqual(g.ask(me, 'player:tax', { slot: 1, delta: 1 }), { error: 'err.notPossible' });
  assert.deepEqual(g.ask(me, 'player:tax', { slot: 1, delta: 3 }), { error: 'err.notPossible' });
  assert.equal(pState().tax[0], 2);
  assert.deepEqual(g.ask(me, 'player:undo'), { ok: true });
  assert.equal(pState().tax[0], 0);
});

test('taxStep 3: the rows show 3, the event takes 3 and refuses 2', () => {
  const { g, rules, me, pState } = runningGame(3);
  assert.equal(rules.stepOf(g.store.state, 'tax'), 3);
  assert.equal(rules.counterRows(g.store.state, pState()).find((r) => r.kind === 'tax').step, 3);
  assert.deepEqual(g.ask(me, 'player:tax', { slot: 1, delta: 2 }), { error: 'err.notPossible' });
  assert.deepEqual(g.ask(me, 'player:tax', { slot: 1, delta: 3 }), { ok: true });
  assert.equal(pState().tax[0], 3);
  assert.deepEqual(g.ask(me, 'player:undo'), { ok: true });
  assert.equal(pState().tax[0], 0);
});

test('the tax stays between 0 and 99 with taxStep 3', () => {
  const { g, me, pState } = runningGame(3);
  assert.deepEqual(g.ask(me, 'player:tax', { slot: 1, delta: -3 }), { ok: true });
  assert.equal(pState().tax[0], 0, 'clamped at 0');
  for (let i = 0; i < 34; i++) assert.deepEqual(g.ask(me, 'player:tax', { slot: 1, delta: 3 }), { ok: true });
  assert.equal(pState().tax[0], 99, 'clamped at 99');
});
