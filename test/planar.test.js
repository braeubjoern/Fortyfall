// Planechase core (server/core/planar.js): deck, planar die, costs and the view for the
// pages. Plain calls with a fake host.planes(), no sockets and no network.
'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const VL = require('../public/rules.js');
const AVATARS = require('../public/avatars.js');
const host = require('../server/core/host');
const random = require('../server/core/random');
const { store, freshState, newPlayer, completeState, initialState, SCHEMA } = require('../server/core/state');
const game = require('../server/core/game');
const planar = require('../server/core/planar');
const { gameView } = require('../server/core/view');
const playerEvents = require('../server/core/events/player');
const adminEvents = require('../server/core/events/admin');

const realInt = random.int;
const realNow = planar.roll.now;
const realPlanes = host.planes;
const realFormats = host.formats;
const realFeatures = host.features;
const FORMATS = [
  { id: 'commander', name: 'Commander', life: 40, shared: false, game: 'mtg' },
  { id: 'lorcana', name: 'Lorcana', life: 20, shared: false, game: 'other' },
  { id: 'custom', name: 'Custom life total', life: null },
];
const COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'teal', 'grey'];

afterEach(() => {
  random.int = realInt;
  planar.roll.now = realNow;
  host.planes = realPlanes;
  host.formats = realFormats;
  host.features = realFeatures;
});

const plane = (id) => ({ id, name: `Plane ${id}`, kind: 'plane' });
const phenomenon = (id) => ({ id, name: `Phenomenon ${id}`, kind: 'phenomenon' });
const manyPlanes = (n) => Array.from({ length: n }, (_, i) => plane(`p${i + 1}`));
const manyPhenomena = (n) => Array.from({ length: n }, (_, i) => phenomenon(`ph${i + 1}`));

// A shuffle that keeps the order, and the given faces for the planar die (1 to 6).
function fakeRandom(faces = []) {
  const queue = [...faces];
  random.int = (min, max) => {
    if (min === 1 && max === 7) return queue.length ? queue.shift() : 3;
    return max === undefined ? min - 1 : max - 1;
  };
}

function setup({ players = 2, planes = manyPlanes(30), part = true, cards = true, turns = false, format = 'commander', teams = null } = {}) {
  host.formats = FORMATS;
  host.features = { cards };
  host.planes = () => planes.map((c) => ({ ...c }));
  store.state = freshState();
  store.pendingRestore = null;
  const st = store.state;
  st.settings.startMode = 'auto';
  st.settings.animations = false;
  st.settings.format = format;
  st.settings.parts = { ...st.settings.parts, planechase: part };
  if (turns) st.settings.turnTimer = 0;
  const ps = [];
  for (let i = 0; i < players; i++) {
    const p = newPlayer({ name: `P${i + 1}`, color: COLORS[i], avatar: AVATARS.ids[i], life: 40 });
    if (teams) p.team = teams[i];
    st.players.push(p);
    ps.push(p);
  }
  assert.equal(game.startGame(), null);
  if (turns) game.startTurns();
  return { st, ps };
}

const pile = (st) => (st.planar ? [st.planar.card, ...st.planar.deck] : []);
const view = () => gameView(0).planar;
const active = (st) => VL.activePlayer(st);

test('deck: 10 per player, at most 40, at most 2 phenomena per player, each card once', () => {
  let { st } = setup({ players: 2, planes: [...manyPlanes(30), ...manyPhenomena(10)] });
  let all = pile(st);
  assert.equal(all.length, 20, '10 per player');
  assert.equal(all.filter((c) => c.kind === 'phenomenon').length, 4);
  assert.equal(new Set(all.map((c) => c.id)).size, all.length);

  ({ st } = setup({ players: 4, planes: [...manyPlanes(60), ...manyPhenomena(20)] }));
  all = pile(st);
  assert.equal(all.length, 40);
  assert.equal(all.filter((c) => c.kind === 'phenomenon').length, 8);
  assert.equal(new Set(all.map((c) => c.id)).size, all.length);

  ({ st } = setup({ players: 1, planes: [...manyPlanes(3), ...manyPhenomena(5)] }));
  all = pile(st);
  assert.equal(all.length, 5, 'fewer cards when there are fewer');
  assert.equal(all.filter((c) => c.kind === 'plane').length, 3);
  assert.equal(all.filter((c) => c.kind === 'phenomenon').length, 2);
});

test('deck: no planes at all leaves the game running without a deck', () => {
  const { st, ps } = setup({ planes: [] });
  assert.equal(st.phase, 'running');
  assert.equal(st.planar, null);
  assert.equal(view(), null);
  assert.equal(planar.roll(ps[0].id), 'err.notPossible');

  const only = setup({ players: 1, planes: manyPhenomena(5) });
  assert.equal(only.st.planar, null, 'no plane to open');
});

test('deck: made at the start and when the part is switched on in a running game', () => {
  const { st } = setup({ part: false });
  assert.equal(st.planar, null);
  assert.equal(view(), null);
  st.settings.parts.planechase = true;
  planar.start();
  assert.ok(st.planar);
  assert.equal(st.planar.card.kind, 'plane');
  assert.equal(view().card.id, st.planar.card.id);
});

test('start: phenomena on top go to the bottom until a plane is open', () => {
  fakeRandom();
  const { st } = setup({ players: 1, planes: [phenomenon('ph1'), phenomenon('ph2'), ...manyPlanes(6)] });
  assert.equal(st.planar.card.id, 'p1');
  assert.deepEqual(st.planar.deck.map((c) => c.id), ['p2', 'p3', 'p4', 'p5', 'p6', 'ph1', 'ph2']);
  assert.equal(view().left, 7);
});

test('die: 1 walk, 1 chaos, 4 blank', () => {
  const faces = [[1, 'walk'], [2, 'chaos'], [3, 'blank'], [4, 'blank'], [5, 'blank'], [6, 'blank']];
  for (const [face, want] of faces) {
    const { ps } = setup({ players: 1, planes: manyPlanes(4) });
    fakeRandom([face]);
    assert.equal(planar.roll(ps[0].id), null);
    assert.equal(view().die.face, want);
    assert.equal(view().die.id, 1);
  }
});

test('walk, chaos and blank through a roll', () => {
  fakeRandom();
  let { st, ps } = setup({ players: 1, planes: manyPlanes(4) });
  fakeRandom([1]);
  assert.equal(planar.roll(ps[0].id), null);
  assert.equal(view().card.id, 'p2', 'walk opens the next card at once');
  assert.equal(view().seq, 2);
  assert.equal(view().left, 3);
  assert.deepEqual(st.planar.deck.map((c) => c.id), ['p3', 'p4', 'p1'], 'the old card goes to the bottom');

  ({ st, ps } = setup({ players: 1, planes: manyPlanes(4) }));
  fakeRandom([2, 2]);
  assert.equal(planar.roll(ps[0].id), null);
  assert.equal(view().card.id, 'p1', 'chaos: the card stays');
  assert.deepEqual({ ...view().chaos, at: 0 }, { id: 1, name: 'Plane p1', at: 0 });
  assert.ok(view().chaos.at > 0);
  assert.equal(planar.roll(ps[0].id), null);
  assert.equal(view().chaos.id, 2, 'the chaos id grows');

  ({ st, ps } = setup({ players: 1, planes: manyPlanes(4) }));
  fakeRandom([3]);
  assert.equal(planar.roll(ps[0].id), null);
  assert.equal(view().card.id, 'p1', 'blank: nothing happens');
  assert.equal(view().chaos, null);
  assert.equal(view().seq, 1);
});

test('planeswalk and planarChaos do the same without a roll and without cost', () => {
  fakeRandom();
  const { ps } = setup({ players: 1, planes: manyPlanes(4) });
  fakeRandom([3]);
  assert.equal(planar.roll(ps[0].id), null); // blank, cost 1
  const die = view().die;
  assert.equal(planar.planeswalk(ps[0].id), null);
  assert.equal(view().card.id, 'p2');
  assert.equal(view().cost, 1, 'no new cost');
  assert.deepEqual(view().die, die, 'no new die');
  assert.equal(planar.chaos(ps[0].id), null);
  assert.equal(view().chaos.name, 'Plane p2');
  assert.equal(view().cost, 1);
  assert.deepEqual(view().die, die);
});

test('a deck of one card opens that card again when travelling on', () => {
  const { st, ps } = setup({ players: 1, planes: [plane('only')] });
  assert.equal(view().left, 0);
  assert.equal(planar.planeswalk(ps[0].id), null);
  assert.equal(view().card.id, 'only');
  assert.equal(view().seq, 2);
  assert.equal(st.planar.deck.length, 0);
});

test('an open phenomenon: roll and chaos answer planar.resolve, planeswalk travels on', () => {
  const { st, ps } = setup({ players: 1, planes: manyPlanes(4) });
  st.planar.card = phenomenon('phx');
  const cost = view().cost;
  assert.equal(planar.roll(ps[0].id), 'planar.resolve');
  assert.equal(planar.chaos(ps[0].id), 'planar.resolve');
  assert.equal(view().cost, cost, 'a refused roll costs nothing');
  assert.equal(view().die, null);
  assert.equal(planar.planeswalk(ps[0].id), null);
  assert.equal(view().card.kind, 'plane');
});

test('who may act: with turns only the active player, without turns everybody, the game master always', () => {
  let { st, ps } = setup({ players: 3, turns: true });
  const first = active(st);
  const other = ps.find((p) => p.id !== first.id);
  fakeRandom([3, 3]);
  assert.equal(planar.roll(other.id), 'err.notYourTurn');
  assert.equal(planar.planeswalk(other.id), 'err.notYourTurn');
  assert.equal(planar.chaos(other.id), 'err.notYourTurn');
  assert.equal(planar.roll(first.id), null);
  assert.equal(planar.roll('gm'), null);

  ({ ps } = setup({ players: 3 }));
  fakeRandom([3, 3, 3]);
  for (const p of ps) assert.equal(planar.roll(p.id), null, 'without turns every player may roll');
});

test('who may act: an eliminated player and an unknown player may not', () => {
  const { st, ps } = setup({ players: 3 });
  st.players[2].life = 0;
  assert.ok(VL.isDead(st.players[2], st));
  assert.equal(planar.roll(ps[2].id), 'err.notPossible');
  assert.equal(planar.roll('nobody'), 'err.notPossible');
  assert.equal(planar.roll(null), 'err.notPossible', 'no player (the player events)');
  assert.equal(planar.roll(ps[0].id), null, 'the others still may');
});

test('cost without turns: the same player again pays more, somebody else starts again', () => {
  const { ps } = setup({ players: 2 });
  fakeRandom([3, 3, 3, 3]);
  assert.equal(planar.roll(ps[0].id), null);
  assert.deepEqual([view().cost, view().rolls, view().by], [1, 1, null]);
  assert.equal(planar.roll(ps[0].id), null);
  assert.equal(view().cost, 2);
  assert.equal(planar.roll(ps[1].id), null);
  assert.equal(view().cost, 1, 'somebody else starts again at 0, this roll makes 1');
  assert.equal(planar.roll(ps[0].id), null);
  assert.equal(view().cost, 1);
});

test('cost with turns: per turn, and a game master roll counts for the active player', () => {
  const { st } = setup({ players: 3, turns: true });
  const first = active(st);
  fakeRandom([3, 3, 3, 3]);
  assert.equal(planar.roll('gm'), null);
  assert.deepEqual([view().by, view().cost], [first.id, 1], 'the game master counts for the active player');
  assert.deepEqual({ ...view().die, at: 0, until: 0 }, { id: 1, face: 'blank', by: 'gm', name: '', at: 0, until: 0 });
  assert.equal(planar.roll(first.id), null);
  assert.equal(view().cost, 2);
  game.stepTurn(1);
  const second = active(st);
  assert.deepEqual([view().by, view().cost], [second.id, 0], 'a new turn starts at 0');
  assert.equal(planar.roll(second.id), null);
  assert.equal(view().cost, 1);
  game.stepTurn(1);
  game.stepTurn(1);
  assert.equal(active(st).id, first.id);
  assert.equal(view().cost, 0, 'the first player starts again in the next round');
  assert.equal(planar.roll(first.id), null);
  assert.equal(view().cost, 1);
});

test('cost in shared-life teams: each member has their own count', () => {
  const { st } = setup({ players: 4, turns: true, teams: [1, 1, 2, 2] });
  st.settings.sharedLife = true;
  const teamOne = st.players.filter((p) => p.team === 1);
  const onTeamOne = () => teamOne.find((p) => p.id === active(st).id) || null;
  // Walk the turn order to a member of team 1 and let them roll.
  fakeRandom([3, 3]);
  let guard = 0;
  while (!onTeamOne() && guard++ < 4) game.stepTurn(1);
  const first = onTeamOne();
  assert.ok(first);
  assert.equal(planar.roll(first.id), null);
  assert.equal(view().cost, 1);
  const mate = teamOne.find((p) => p.id !== first.id);
  guard = 0;
  while (active(st).id !== mate.id && guard++ < 4) game.stepTurn(1);
  assert.equal(active(st).id, mate.id);
  assert.equal(view().cost, 0, 'the team mate starts at 0, not at the count of the other');
  assert.equal(planar.roll(mate.id), null);
  assert.equal(view().cost, 1);
});

test('lock: a running die refuses the next roll; without animations there is no lock', () => {
  const { st, ps } = setup({ players: 1, planes: manyPlanes(4) });
  st.settings.animations = true;
  let now = 100000;
  planar.roll.now = () => now;
  fakeRandom([3, 3]);
  assert.equal(planar.roll(ps[0].id), null);
  assert.deepEqual({ at: view().die.at, until: view().die.until }, { at: now, until: now + VL.ROLL_LOCK_MS });
  assert.equal(planar.roll(ps[0].id), 'err.rollRunning');
  assert.equal(view().cost, 1, 'a refused roll does not count');
  now += VL.ROLL_LOCK_MS;
  assert.equal(planar.roll(ps[0].id), null, 'after the lock it works again');

  const again = setup({ players: 1, planes: manyPlanes(4) });
  fakeRandom([1, 1]);
  assert.equal(planar.roll(again.ps[0].id), null);
  assert.equal(view().die.until, 0, 'animations off: until is 0');
  const opened = view().card.id;
  assert.equal(planar.roll(again.ps[0].id), null, 'animations off: no lock');
  assert.notEqual(view().card.id, opened, 'the new card is open at once in the state');
});

test('the planar roll does not touch state.roll', () => {
  const { st, ps } = setup({ players: 1, planes: manyPlanes(4) });
  st.roll = { id: 99, kind: 'd6', result: 4, by: ps[0].id, at: 1, until: 0 };
  fakeRandom([2]);
  assert.equal(planar.roll(ps[0].id), null);
  assert.deepEqual(st.roll, { id: 99, kind: 'd6', result: 4, by: ps[0].id, at: 1, until: 0 });
});

test('part off, other games and no running game', () => {
  let { st, ps } = setup({ part: false });
  assert.equal(st.planar, null);
  assert.equal(planar.roll(ps[0].id), 'err.partOff');

  ({ st, ps } = setup({ format: 'lorcana' }));
  assert.equal(st.planar, null, 'other games have no deck');
  assert.equal(view(), null);
  assert.equal(planar.roll(ps[0].id), 'err.notPossible');

  ({ st, ps } = setup({}));
  game.toLobby();
  assert.equal(st.planar, null, 'toLobby clears everything');
  assert.equal(view(), null);
  assert.equal(planar.roll(ps[0].id), 'err.notPossible', 'no running game');
});

test('switching the part off clears everything, a restart makes a new deck', () => {
  const { st, ps } = setup({ players: 2 });
  fakeRandom([2]);
  assert.equal(planar.roll(ps[0].id), null);
  assert.ok(view().chaos);
  st.settings.parts.planechase = false;
  planar.clear();
  assert.equal(st.planar, null);
  assert.equal(view(), null);

  st.settings.parts.planechase = true;
  assert.equal(game.startGame(), null);
  assert.ok(st.planar);
  assert.deepEqual([view().seq, view().cost, view().die, view().chaos], [1, 0, null, null], 'a new deck starts fresh');
});

test('view: only the open card, never the deck order', () => {
  fakeRandom();
  setup({ players: 1, planes: [plane('open1'), plane('hidden2'), plane('hidden3')] });
  const v = view();
  assert.deepEqual(Object.keys(v).sort(), ['by', 'card', 'chaos', 'cost', 'die', 'left', 'rolls', 'seq']);
  assert.deepEqual(v.card, { id: 'open1', name: 'Plane open1', kind: 'plane' });
  const text = JSON.stringify(v);
  assert.ok(!text.includes('hidden2') && !text.includes('hidden3'), 'the pile stays on the server');
});

test('saved game: the deck is kept, SCHEMA grows by one, older saves get planar null', () => {
  assert.equal(SCHEMA, 9);
  const { st, ps } = setup({ players: 2 });
  fakeRandom([3]);
  assert.equal(planar.roll(ps[0].id), null);
  const restored = completeState(JSON.parse(JSON.stringify(st)));
  assert.equal(restored.schema, 9);
  assert.deepEqual(restored.planar, st.planar, 'the deck survives the save');

  const old = JSON.parse(JSON.stringify(st));
  delete old.planar;
  assert.equal(completeState(old).planar, null, 'an older save has no deck yet');
  old.planar = { card: { id: 1 }, deck: 'no pile' };
  assert.equal(completeState(old).planar, null, 'a broken deck does not fit');

  const older = JSON.parse(JSON.stringify(st));
  older.schema = SCHEMA - 1;
  const fresh = initialState({ state: older, savedAt: Date.now() });
  assert.equal(fresh.planar, null, 'a game of the older schema starts new');
  assert.equal(fresh.schema, SCHEMA);
  assert.equal(fresh.settings, older.settings, 'the settings stay');
});

test('cards removed meanwhile: the deck stays in the game, the view is null', () => {
  const { st, ps } = setup({ players: 2 });
  const open = view().card;
  host.features = { cards: false };
  assert.equal(gameView(0).planar, null);
  assert.ok(st.planar, 'the saved deck keeps its card ids');
  assert.equal(planar.roll(ps[0].id), 'err.notPossible');
  host.features = { cards: true };
  assert.deepEqual(view().card, open, 'with the cards back the same plane shows');
});

test('the socket events of players and the console', () => {
  const { st, ps } = setup({ players: 1, planes: manyPlanes(4) });
  fakeRandom([3, 3]);
  const handlers = {};
  let broadcasts = 0;
  let me = ps[0];
  playerEvents({
    io: { emit() {} }, socket: { id: 's1', data: {} },
    on: (ev, fn) => { handlers[ev] = fn; }, ack: (cb, payload) => cb(payload),
    currentPlayer: () => me, removePlayer() {}, broadcast: () => { broadcasts++; },
  });
  let answer;
  handlers['player:planarRoll']({}, (r) => { answer = r; });
  assert.deepEqual(answer, { ok: true });
  assert.equal(broadcasts, 1);
  assert.equal(view().die.by, ps[0].id);
  me = null;
  handlers['player:planeswalk']({}, (r) => { answer = r; });
  assert.deepEqual(answer, { error: 'err.notPossible' });
  assert.equal(broadcasts, 1, 'a refused roll is not broadcast by the handler');

  const adminHandlers = {};
  adminEvents({
    io: { emit() {} }, adminOn: (ev, fn) => { adminHandlers[ev] = fn; },
    removePlayer() {}, logEvent() {}, hostSettings: () => ({ error: null, apply() {} }), broadcast() {},
  });
  assert.equal(adminHandlers['admin:planarChaos']({}), null);
  assert.ok(view().chaos);
  assert.equal(adminHandlers['admin:planarRoll']({}), null);
  assert.equal(view().die.by, 'gm');
  assert.equal(st.planar.card.id, view().card.id);

  // Switching the part in the settings: off clears the deck, on makes a new one in the running game.
  // (13b puts the part into VL.PARTS; lend it here until then, so the settings check accepts it.)
  const lent = !VL.PARTS.includes('planechase');
  if (lent) VL.PARTS.push('planechase');
  try {
    assert.equal(adminHandlers['admin:settings']({ parts: { planechase: false } }), undefined);
    assert.equal(st.planar, null);
    assert.equal(view(), null);
    assert.equal(adminHandlers['admin:settings']({ parts: { planechase: true } }), undefined);
    assert.ok(st.planar);
    assert.equal(view().card.kind, 'plane');
  } finally {
    if (lent) VL.PARTS.splice(VL.PARTS.indexOf('planechase'), 1);
  }
});
