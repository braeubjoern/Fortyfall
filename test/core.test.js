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

test('every file of server/core loads without Node.js', () => {
  const files = coreFiles(CORE);
  assert.ok(files.length >= 14, `only ${files.length} files found`); // the 14 files of the core today
  const loader = createLoader();
  for (const file of files) assert.doesNotThrow(() => loader.load(path.relative(ROOT, file)), file);
});

test('the loader refuses Node modules and files outside the core', () => {
  const loader = createLoader();
  assert.throws(() => loader.require('fs'), /not allowed/);
  assert.throws(() => loader.require('../../test/helpers.js'), /outside the core/);
});

test('a whole game runs through the core events', () => {
  const g = setup();
  assert.deepEqual(g.warnings, []);
  assert.ok(g.loader.load('server/core/host.js').formats.some((f) => f.id === 'commander'));

  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  const players = joinEight(g);
  const late = g.connectSocket('p8');
  const ninth = g.ask(late, 'player:join', { name: 'Ninth', color: g.limits.COLORS[8], avatar: g.avatars.ids[8] });
  assert.equal(ninth.error, 'err.maxPlayers');
  assert.deepEqual(ninth.params, { n: 8 });

  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });
  const [p1] = players;
  const life = (state) => state.players.find((p) => p.id === p1.playerId).life;
  assert.equal(g.lastState(p1).phase, 'running');
  assert.equal(life(g.lastState(p1)), 40);

  assert.deepEqual(g.ask(p1, 'player:life', { delta: -5 }), { ok: true });
  assert.equal(life(g.lastState(p1)), 35);
  assert.deepEqual(g.ask(p1, 'player:undo'), { ok: true });
  assert.equal(life(g.lastState(p1)), 40);

  // Bad values are refused and change nothing.
  const settings = JSON.stringify(g.lastState(gm).settings);
  assert.equal(g.ask(gm, 'admin:settings', { startingLife: 'abc' }).error, 'err.lifeInvalid');
  assert.equal(g.ask(gm, 'admin:settings', { format: 'nope' }).error, 'err.formatUnknown');
  assert.equal(JSON.stringify(g.lastState(gm).settings), settings);

  assert.deepEqual(g.ask(p1, 'player:roll', { kind: 'd20' }), { ok: true });
  const { roll } = g.lastState(p1);
  assert.ok(roll.result >= 1 && roll.result <= 20, `d20 gave ${roll.result}`);

  assert.equal(g.ask(p1, 'admin:start').error, 'err.noAdmin');

  for (const client of [gm, late, ...players]) {
    for (const m of client.sent.filter((x) => x.ev === 'state')) {
      const text = JSON.stringify(m.data);
      assert.ok(!text.includes('"token"'), `state to ${client.id} has a token field`);
      for (const p of players) assert.ok(!text.includes(p.token), `state to ${client.id} has a token`);
    }
  }
});

test('a saved session brings its players back after a restart', () => {
  const g = setup();
  const players = joinEight(g);
  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });

  // Saved to disk and read back: JSON, then completeState, then the restart decision.
  const saved = { state: g.completeState(JSON.parse(JSON.stringify(g.store.state))), savedAt: Date.now() };
  g.store.state = g.initialState(saved);
  assert.equal(g.store.pendingRestore, saved);
  assert.equal(g.store.state.players.length, 0);

  // After the restart the phones wait, and the console decides.
  const gm2 = g.connectSocket('gm2');
  gm2.socket.data.isAdmin = true;
  const phone = g.connectSocket('phone');
  assert.deepEqual(g.ask(phone, 'player:hello', { token: players[0].token }), { ok: false, pending: true });
  assert.equal(g.ask(phone, 'player:join', { name: 'Late', color: 'red', avatar: g.avatars.ids[0] }).error, 'err.restorePending');
  assert.deepEqual(g.ask(gm2, 'admin:restore', { restore: true }), { ok: true });
  assert.equal(g.store.pendingRestore, null);
  assert.equal(g.store.state.players.length, 8);
  assert.equal(g.store.state.phase, 'running');
  for (const p of players) assert.deepEqual(g.ask(phone, 'player:hello', { token: p.token }), { ok: true, id: p.playerId });
});

test('rules of a mode: goal, steps and parts work through the core, also for the phone app', () => {
  const g = setup();
  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  const [p1, p2] = joinEight(g);
  assert.deepEqual(g.ask(gm, 'admin:settings', { format: 'lorcana' }), { ok: true });
  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });
  const me = () => g.lastState(p1).players.find((p) => p.id === p1.playerId);
  assert.equal(me().life, 0);
  assert.equal(g.ask(p1, 'player:life', { delta: 5 }).error, 'err.notPossible', 'only the active steps');
  assert.equal(g.ask(p1, 'player:life', { delta: -1 }).error, undefined);
  assert.equal(me().life, 0, 'life cannot go below 0 with a goal');
  assert.equal(g.ask(p1, 'player:poison', { delta: 1 }).error, 'err.partOff');
  assert.equal(g.ask(p1, 'player:cmd', { fromId: p2.playerId, delta: 1 }).error, 'err.partOff');
  assert.equal(g.ask(p1, 'player:marker', { kind: 'monarch', on: true }).error, 'err.partOff');
  assert.equal(g.ask(p1, 'player:blessing', { on: true }).error, 'err.partOff');
  for (let i = 0; i < 20; i++) g.ask(p1, 'player:life', { delta: 1 });
  const VL = g.loader.load('public/rules.js');
  assert.equal(VL.winner(g.store.state).players[0].id, p1.playerId, 'the goal wins');
});

test('the saved game: its fields belong to its number', () => {
  const g = setup();
  const p = g.state.newPlayer({ name: 'A', color: 'red', avatar: g.avatars.ids[0], life: 40 });
  const keys = (o) => Object.keys(o).sort().join(' ');
  const now = { schema: g.state.SCHEMA, game: keys(g.state.freshState()), player: keys(p), turn: keys(g.state.freshTurn()) };
  // Fields changed? Raise SCHEMA in server/core/state.js, then adapt this list. Running games end with that update.
  assert.deepEqual(now, {
    schema: 6,
    game: 'attacks clock goal history markers match next phase players recent roll round schema settings shared startPlayerId startRoll table turn version waiting',
    player: 'avatar blessing cmd cmdFree color conceded counters device energy experience id life name out partner poison profile tax team theme token',
    turn: 'active combatAt confirmed issue number order startedAt status',
  });
});

test('a state saved by an older version loads with the default rules, wrong own modes are dropped', () => {
  const g = setup();
  const old = JSON.parse(JSON.stringify(g.store.state));
  for (const k of ['goal', 'steps', 'parts', 'ownModes']) delete old.settings[k];
  old.settings.directAttack = false;
  const s = g.completeState(old).settings;
  assert.equal(s.goal, null);
  assert.deepEqual(JSON.parse(JSON.stringify(s.steps)), [1, 5]);
  assert.equal(s.parts.cmd, true);
  assert.equal(s.parts.attack, false, 'the attack switch stays the truth');
  const bad = JSON.parse(JSON.stringify(g.store.state));
  bad.settings.ownModes = [
    { id: 'own-1', name: 'Fine', life: 20, goal: 5, steps: [2, null], parts: { dice: false } },
    { id: 'own-2', name: '', life: 20 }, { id: 'x', name: 'Bad id', life: 20 },
    { id: 'own-3', name: 'Bad life', life: 0 }, { id: 'own-4', name: 'Bad part', life: 20, parts: { nope: true } },
  ];
  bad.settings.format = 'own-1';
  assert.equal(g.completeState(bad).settings.format, 'custom', 'the settings are not (any more) what the mode says');
  Object.assign(bad.settings, { startingLife: 20, goal: 5, steps: [2, null] });
  bad.settings.parts.dice = false;
  const t = g.completeState(bad).settings;
  assert.deepEqual(JSON.parse(JSON.stringify(t.ownModes.map((m) => m.id))), ['own-1']);
  assert.equal(t.format, 'own-1');
});

test('a saved player with an avatar that no longer exists gets a free one of the look, the name stays', () => {
  const g = setup();
  const base = g.state.freshState();
  const [taken] = g.avatars.sets.collective;
  const player = (id, avatar, theme = null) => ({ ...g.state.newPlayer({ name: id, color: 'red', avatar, life: 40 }), id, theme });
  const saved = { ...base, settings: { ...base.settings, theme: 'collective', playerThemes: true },
    players: [player('Necromancer Cow', 'cow-necromancer'), player('Bo', taken), player('Cy', 'parrot-umbrella', 'underwater'), ...Array.from({ length: 5 }, (_, i) => player(`P${i}`, 'gone'))] };
  const st = g.completeState(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual([...st.players.map((p) => p.name)], saved.players.map((p) => p.name));
  assert.equal(st.players[1].avatar, taken);
  assert.ok(g.avatars.sets.underwater.includes(st.players[2].avatar), 'the own look of the player');
  for (const i of [0, 3, 4, 5, 6, 7]) assert.ok(g.avatars.sets.collective.includes(st.players[i].avatar));
  assert.equal(new Set(st.players.map((p) => p.avatar)).size, 8, 'no avatar twice');
});
