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

// Joins eight players (all colours and avatars differ), as in test/core.test.js.
function joinEight(g) {
  const colors = g.limits.COLORS;
  return Array.from({ length: 8 }, (_, i) => {
    const client = g.connectSocket(`p${i}`);
    const r = g.ask(client, 'player:join', { name: `Player ${i + 1}`, color: colors[i], avatar: g.avatars.ids[i] });
    assert.equal(r.ok, true);
    return { ...client, playerId: r.id, token: r.token };
  });
}

// The time limit of the game: a clock of matchTime minutes, the extra turns after time is up, the shifts.
const MIN = 60000;

// A running game with a time limit of `minutes` (0 = none), the turn order and a game master.
function running(minutes) {
  const g = setup();
  const gm = g.connectSocket('gm');
  gm.socket.data.isAdmin = true;
  const clients = joinEight(g);
  // turns need a turn timer; the order is then confirmed, here it is set and started directly
  assert.deepEqual(g.ask(gm, 'admin:settings', { turnTimer: 60, opts: { matchTime: minutes } }), { ok: true });
  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });
  const game = g.loader.load('server/core/game.js');
  const rules = g.loader.load('public/rules.js');
  if (g.store.state.turn.status !== 'running') {
    g.store.state.turn.order = g.store.state.players.map((p) => p.id);
    game.startTurns();
  }
  return { g, gm, game, rules, clients, state: g.store.state };
}

test('a game with matchTime gets a clock, without one none', () => {
  const none = running(0);
  assert.equal(none.state.clock.endsAt, null);
  assert.equal(none.state.clock.extra, null);
  assert.equal(none.rules.clockState(none.state, Date.now()), null);

  const timed = running(2);
  const left = timed.rules.clockState(timed.state, Date.now());
  assert.equal(left.phase, 'run');
  assert.equal(left.extra, null);
  assert.ok(Math.abs(left.left - 2 * MIN) < 5000, 'about two minutes');
  // not running: no clock is shown
  timed.state.phase = 'lobby';
  assert.equal(timed.rules.clockState(timed.state, Date.now()), null);
});

test('after time is up: the turn ends, five extra turns, then over; stepping back undoes them', () => {
  const { game, rules, state } = running(1);
  const t = state.turn;
  state.clock.endsAt = Date.now() - 1; // time is up
  assert.equal(state.clock.extra, null, 'the turn that ran when time was up is not counted yet');
  assert.equal(rules.clockState(state, Date.now()).phase, 'last');

  const extra = () => state.clock.extra;
  for (let n = 1; n <= 5; n++) {
    game.stepTurn(1);
    assert.equal(extra(), n, `extra turn ${n} begun`);
    assert.equal(rules.clockState(state, Date.now()).phase, 'extra');
  }
  game.stepTurn(1);
  assert.equal(extra(), 6);
  assert.equal(rules.clockState(state, Date.now()).phase, 'over');
  game.stepTurn(1);
  assert.equal(extra(), 6, 'stays at 6');

  game.stepTurn(-1);
  assert.equal(extra(), 5);
  for (let n = 4; n >= 1; n--) {
    game.stepTurn(-1);
    assert.equal(extra(), n);
  }
  game.stepTurn(-1);
  assert.equal(extra(), null, 'back to the turn that ran when time was up');
  assert.equal(rules.clockState(state, Date.now()).phase, 'last');
  assert.equal(t.status, 'running');
});

test('the start of the game and time up without running turns', () => {
  const { game, rules, state } = running(0);
  state.clock = { endsAt: Date.now() - 1, extra: null };
  state.turn.status = 'confirm';
  assert.equal(rules.clockState(state, Date.now()).phase, 'noTurns');
  game.stepTurn(1); // not running: nothing counts
  assert.equal(state.clock.extra, null);
});

test('resuming a saved session moves the end by the time the server was off', () => {
  const { game, state } = running(3);
  const before = state.clock.endsAt;
  game.resumeTurn(Date.now() - 10000);
  const shift = state.clock.endsAt - before;
  assert.ok(Math.abs(shift - 10000) < 2000, `shifted by about 10 s, was ${shift} ms`);
});

test('a changed matchTime while a game runs counts from the start of the game', () => {
  const { g, gm, state } = running(2);
  state.history = { ...state.history, startedAt: Date.now() - 60000 };
  assert.deepEqual(g.ask(gm, 'admin:settings', { opts: { matchTime: 5 } }), { ok: true });
  assert.equal(state.clock.extra, null);
  assert.ok(Math.abs(state.clock.endsAt - (state.history.startedAt + 5 * MIN)) < 1000, 'start + 5 minutes');
  assert.deepEqual(g.ask(gm, 'admin:settings', { opts: { matchTime: 0 } }), { ok: true });
  assert.equal(state.clock.endsAt, null);
});

// The question when time is up and the five extra turns are over with no winner: keep playing or end as a draw.
test('the question is due only when the time is up, no winner and not answered yet', () => {
  const { rules, state, game } = running(1);
  const due = () => rules.clockAsk(state, Date.now());
  assert.equal(due(), false, 'running');
  state.clock.endsAt = Date.now() - 1;
  assert.equal(due(), false, 'last turn of the time');
  game.stepTurn(1);
  assert.equal(due(), false, 'extra turn 1');
  for (let n = 2; n <= 6; n++) game.stepTurn(1);
  assert.equal(state.clock.extra, 6);
  assert.equal(due(), true, 'over');
  state.clock.goOn = true;
  assert.equal(due(), false, 'answered: keep playing');
  state.clock.goOn = false;
  for (const p of state.players.slice(1)) p.life = rules.LIFE_MIN; // all but one are out
  assert.equal(due(), false, 'a winner');
});

test('time up without turn tracking is due; with the turn timer on, while the order is set, it is not', () => {
  const { rules, state } = running(0);
  state.clock = { endsAt: Date.now() + 60000, extra: null };
  state.turn.status = 'confirm';
  assert.equal(rules.clockAsk(state, Date.now()), false, 'time left');
  state.clock.endsAt = Date.now() - 1;
  assert.equal(rules.clockAsk(state, Date.now()), false, 'time up, turn timer on: the extra turns still come');
  state.settings.turnTimer = null;
  assert.equal(rules.clockAsk(state, Date.now()), true, 'time up, no turns tracked');
  state.phase = 'lobby';
  assert.equal(rules.clockAsk(state, Date.now()), false, 'no game');
});

test('the game master: keep playing goes on and is not asked again; a refused answer when not due', () => {
  const { g, gm, state, rules, game } = running(1);
  assert.deepEqual(g.ask(gm, 'admin:clockGoOn'), { error: 'err.notPossible' }, 'not due yet');
  state.clock.endsAt = Date.now() - 1;
  for (let n = 0; n < 6; n++) game.stepTurn(1);
  assert.equal(rules.clockAsk(state, Date.now()), true);
  assert.deepEqual(g.ask(gm, 'admin:clockGoOn'), { ok: true });
  assert.equal(state.clock.goOn, true);
  assert.equal(state.phase, 'running');
  assert.equal(rules.clockAsk(state, Date.now()), false);
  assert.equal(rules.clockState(state, Date.now()).phase, 'over', 'the clock goes on, no longer asked');
  assert.deepEqual(g.ask(gm, 'admin:clockGoOn'), { error: 'err.notPossible' }, 'the second answer is refused');
});

test('the game master: end as a draw goes to the lobby, nobody has won', () => {
  const { g, gm, state, game, rules } = running(1);
  state.clock.endsAt = Date.now() - 1;
  for (let n = 0; n < 6; n++) game.stepTurn(1);
  assert.deepEqual(g.ask(gm, 'admin:toLobby'), { ok: true });
  assert.equal(state.phase, 'lobby');
  assert.equal(state.players.length, 8, 'the seats stay');
  assert.equal(state.clock.goOn, undefined, 'the lobby has no clock answer');
  assert.equal(rules.winner(state), null, 'a draw is not a win');
});

test('a player: a device that all players sit on may answer; one player of several devices may not', () => {
  const { g, clients, state, rules, game } = running(1);
  state.clock.endsAt = Date.now() - 1;
  for (let n = 0; n < 6; n++) game.stepTurn(1);
  assert.equal(rules.clockAsk(state, Date.now()), true);
  const [one, ...rest] = clients;
  // one player's phone: the other seven sit elsewhere
  assert.deepEqual(g.ask(one, 'player:clock', { goOn: true, tokens: [one.token] }), { error: 'err.tableOthers' });
  assert.equal(state.clock.goOn, undefined, 'nothing changed');
  // all eight on this device (the phone that hosts counts the same way)
  const tokens = clients.map((c) => c.token);
  assert.deepEqual(g.ask(one, 'player:clock', { goOn: true, tokens }), { ok: true });
  assert.equal(state.clock.goOn, true);
  assert.equal(rest.length, 7);
});

test('a player: end as a draw on the device that all players sit on', () => {
  const { g, clients, state, rules, game } = running(1);
  state.clock.endsAt = Date.now() - 1;
  for (let n = 0; n < 6; n++) game.stepTurn(1);
  const tokens = clients.map((c) => c.token);
  assert.deepEqual(g.ask(clients[0], 'player:clock', { goOn: false, tokens }), { ok: true });
  assert.equal(state.phase, 'lobby');
  assert.equal(state.players.length, 8);
  assert.equal(rules.winner(state), null);
});

test('a new game starts with the question again; a saved game keeps the answer', () => {
  const { g, gm, state, game, rules } = running(1);
  state.clock.endsAt = Date.now() - 1;
  for (let n = 0; n < 6; n++) game.stepTurn(1);
  assert.deepEqual(g.ask(gm, 'admin:clockGoOn'), { ok: true });
  const saved = g.completeState(JSON.parse(JSON.stringify(state)));
  assert.equal(saved.clock.goOn, true, 'kept across a restart');
  assert.deepEqual(g.ask(gm, 'admin:toLobby'), { ok: true });
  assert.deepEqual(g.ask(gm, 'admin:start'), { ok: true });
  assert.equal(state.clock.goOn, undefined, 'a new game: the clock is new');
  assert.equal(rules.clockAsk(state, Date.now()), false, 'no time up yet');
});
