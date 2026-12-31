// Game rules and saving, in this process with an own state folder and clock (no server).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-rules-'));
const FILE = path.join(dir, 'state.json');
process.env.STATE_FILE = FILE;
const VL = require('../public/common.js');
const state = require('../server/state');
const game = require('../server/core/game');
const recent = require('../server/core/recent');
const { store, findPlayer } = state;

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

// A running game of n players p0, p1, … seated clockwise; teams = team number per player (shared life).
function setup(n, { teams, ...settings } = {}) {
  const st = store.state = state.freshState();
  Object.assign(st.settings, { sharedLife: !!teams, turnTimer: 60, ...settings });
  for (let i = 0; i < n; i++) {
    st.players.push({ ...state.newPlayer({ name: `P${i}`, color: String(i), avatar: String(i), life: 40 }), id: `p${i}`, team: teams ? teams[i] : null });
  }
  st.phase = 'running';
  st.startPlayerId = 'p0';
  state.syncSeats();
  VL.seatOrder(st.table).forEach((x, i) => { st.table.seats[x.index].pid = `p${i}`; });
  return st;
}
const running = (st) => { game.beginConfirm(st.startPlayerId); game.startTurns(); return st; };
// All changes at one time: several changes may share a millisecond, only the order in the list counts.
function atTime(at, fn) {
  const clock = recent.now;
  recent.now = () => at;
  try { fn(); } finally { recent.now = clock; }
}
const active = (st) => st.turn.order[st.turn.active];

test('turns: never start with or pass to an eliminated player', () => {
  let st = setup(4);
  findPlayer('p0').life = 0;
  running(st);
  assert.equal(active(st), 'p1');
  assert.equal(st.turn.number, 1);

  st = running(setup(4));
  findPlayer('p1').life = 0;
  game.removePlayer('p0');
  assert.equal(active(st), 'p2', 'the next one still in');
  assert.equal(st.turn.number, 1);

  st = running(setup(4));
  game.stepTurn(-1);
  assert.equal(active(st), 'p3');
  game.removePlayer('p3');
  assert.equal(active(st), 'p0');
  assert.equal(st.turn.number, 2, 'past the end of the order: next round');

  st = running(setup(3));
  game.stepTurn(1);
  game.removePlayer('p0');
  assert.equal(active(st), 'p1', 'someone else leaves: still the same turn');
});

test('concede: a team with shared life gives up turn and markers together', () => {
  const st = running(setup(6, { teams: [1, 2, 3, 1, 2, 3] }));
  st.markers.monarch = 'p0';
  assert.equal(game.concede(findPlayer('p3'), true), null);
  assert.equal(active(st), 'p1');
  assert.equal(st.markers.monarch, 'p1');
});

test('goal: a running game keeps the one it started with', () => {
  const st = setup(2);
  st.phase = 'lobby';
  assert.equal(game.startGame(), null);
  st.settings.goal = 20;
  assert.equal(VL.goalOf(st), null);
  assert.equal(VL.winner(st), null, '40 life is not 20 points');
  st.phase = 'lobby';
  assert.equal(VL.goalOf(st), 20);
  assert.equal(game.startGame(), null);
  assert.equal(VL.goalOf(st), 20);
});

test('attack: without commander damage there is no commander part, an open one is damage like any other', () => {
  const st = setup(2);
  assert.equal(game.attack('p0', 'p1', 5, 3, 1), null);
  st.settings.parts.cmd = false;
  assert.equal(game.answerAttack(st.attacks[0].id, 0, 1, 'p1'), null);
  assert.deepEqual([findPlayer('p1').life, findPlayer('p1').cmd], [36, {}]);
  assert.equal(game.attack('p0', 'p1', 5, 3, 1), 'err.partOff');
  assert.equal(game.attack('p0', 'p1', 5, 0, 1), null);
});

test('roll: the lock ends by itself, also when the clock was set back', () => {
  const st = setup(2);
  st.roll = { id: 1, kind: 'd6', result: 1, by: 'gm', at: Date.now() + 3600000, until: Date.now() + 3600000 + VL.ROLL_LOCK_MS };
  assert.equal(VL.rollLocked(st, Date.now()), false);
  assert.equal(typeof game.roll('d6', 'gm'), 'object');
  assert.equal(VL.rollLocked(st, Date.now()), true);
  assert.equal(game.roll('d6', 'gm'), 'err.rollRunning');
});

test('undo: a large group is taken back completely, however many changes came after it', () => {
  const st = setup(8);
  for (let i = 0; i < 6; i++) game.drain(findPlayer('p0'), 1, 'sum');
  for (let i = 0; i < 6; i++) assert.equal(recent.undo('p0'), true);
  assert.deepEqual(st.players.map((p) => p.life), Array(8).fill(40));
  assert.equal(recent.undo('p0'), false);
});

test('changes: old ones are dropped, a flood is limited to whole groups', () => {
  const st = setup(8);
  const clock = recent.now;
  let now = 1_000_000;
  recent.now = () => now;
  try {
    for (let i = 0; i < 200; i++) game.drain(findPlayer('p0'), 1, 'once');
    assert.ok(st.recent.length <= 400);
    const sizes = {};
    for (const e of st.recent) sizes[e.group] = (sizes[e.group] || 0) + 1;
    assert.ok(Object.values(sizes).every((n) => n === 8), 'no group is cut');
    now += 60_000;
    game.changeCount(findPlayer('p1'), 'poison', 1, {}, 'p1');
    // no player keeps more than 5 entries that are older than 11 s (all entries are old here)
    const old = {};
    for (const e of st.recent) if (now - e.at > 11_000) old[e.pid] = (old[e.pid] || 0) + 1;
    assert.ok(Object.values(old).every((n) => n <= 5), 'no player has more than 5 old entries');
  } finally {
    recent.now = clock;
  }
});

test('changes: the newest five changes of every player stay', () => {
  const st = setup(2);
  const clock = recent.now;
  let now = 1_000_000;
  recent.now = () => now;
  try {
    game.addLife(findPlayer('p1'), 1, 'p1');
    for (let i = 0; i < 12; i++) {
      now += 20_000;
      game.addLife(findPlayer('p0'), 1, 'p0');
    }
    const p0 = st.recent.filter((e) => e.pid === 'p0');
    assert.equal(p0.length, 5, 'only the newest five of p0 stay');
    assert.deepEqual(p0.map((e) => e.at), [now - 80_000, now - 60_000, now - 40_000, now - 20_000, now]);
    assert.equal(st.recent.filter((e) => e.pid === 'p1').length, 1, 'p1 has fewer, so it stays');
    const times = st.recent.map((e) => e.at);
    assert.deepEqual(times, [...times].sort((a, b) => a - b), 'ascending order of at');
  } finally {
    recent.now = clock;
  }
});

test('undo: false when nothing changes any more', () => {
  setup(2);
  const [a, b] = store.state.players;
  game.setPartner(b, true);
  game.changeCmd(a, 'p1', 3, 2, 'p0');
  game.setPartner(b, false);
  assert.equal(a.life, 40);
  assert.equal(recent.undo('p0'), false);
  assert.equal(a.life, 40);
});

test('undo after a correction by the game master: life by the game master blocks it, at the same millisecond too', () => {
  const st = setup(2);
  atTime(1_000_000, () => {
    game.addLife(findPlayer('p0'), -5, 'p0');
    game.setLife(findPlayer('p0'), 40, 'gm');
    assert.equal(VL.undoEntry(st, 'p0', 1_000_000), null, 'Undo is not offered');
    assert.equal(recent.undo('p0'), false);
    assert.equal(findPlayer('p0').life, 40, 'not 45: the correction is not undone');
  });
});

test('undo after a correction by the game master: commander damage by the game master blocks it', () => {
  const st = setup(2);
  atTime(1_000_000, () => {
    game.changeCmd(findPlayer('p0'), 'p1', 3, 1, 'p0');
    assert.equal(findPlayer('p0').life, 37);
    game.changeCmd(findPlayer('p0'), 'p1', -3, 1, 'gm');
    assert.equal(VL.undoEntry(st, 'p0', 1_000_000), null, 'Undo is not offered');
    assert.equal(recent.undo('p0'), false);
    assert.equal(findPlayer('p0').life, 40);
    assert.equal(VL.cmdValue(findPlayer('p0'), 'p1'), 0);
  });
});

test('undo after a correction by the game master: a change to another player leaves undo in place', () => {
  const st = setup(2);
  atTime(1_000_000, () => {
    game.addLife(findPlayer('p0'), -5, 'p0');
    game.addLife(findPlayer('p1'), -1, 'gm');
    assert.equal(VL.undoEntry(st, 'p0', 1_000_000).delta, -5, 'still offered');
    game.addLife(findPlayer('p0'), -1, 'p0'); // merges into the own entry and moves it to the end
    assert.equal(VL.undoEntry(st, 'p0', 1_000_000).delta, -6);
    assert.equal(recent.undo('p0'), true);
    assert.equal(findPlayer('p0').life, 40);
    assert.equal(findPlayer('p1').life, 39, 'the other player stays');
  });
});

test('undo after a correction by the game master: nothing of a drain group can be undone once the game master changed a player it hit', () => {
  const st = setup(4);
  atTime(1_000_000, () => {
    assert.equal(game.drain(findPlayer('p0'), 2, 'sum'), null);
    assert.deepEqual(st.players.map((p) => p.life), [46, 38, 38, 38]);
    game.setLife(findPlayer('p2'), 40, 'gm');
    assert.equal(VL.undoEntry(st, 'p0', 1_000_000), null, 'Undo is not offered for the group');
    assert.equal(recent.undo('p0'), false);
    assert.deepEqual(st.players.map((p) => p.life), [46, 38, 40, 38], 'nothing of the group is taken back');
  });
});

test('undo after a correction by the game master: with shared life a change to a team mate blocks it', () => {
  const st = setup(4, { teams: [1, 1, 2, 2] });
  atTime(1_000_000, () => {
    game.addLife(findPlayer('p0'), -5, 'p0');
    assert.deepEqual(st.players.map((p) => p.life), [35, 35, 40, 40]);
    game.setLife(findPlayer('p1'), 40, 'gm');
    assert.equal(VL.undoEntry(st, 'p0', 1_000_000), null, 'Undo is not offered');
    assert.equal(recent.undo('p0'), false);
    assert.deepEqual(st.players.map((p) => p.life), [40, 40, 40, 40], 'not 45 for the team');
  });
});

test('undo after a correction by the game master: a new own change after it can be undone, without falling back to the older one', () => {
  const st = setup(2);
  atTime(1_000_000, () => {
    game.addLife(findPlayer('p0'), -5, 'p0');
    game.setLife(findPlayer('p0'), 40, 'gm');
    game.addLife(findPlayer('p0'), -1, 'p0');
    assert.equal(VL.undoEntry(st, 'p0', 1_000_000).delta, -1, 'the new change is offered');
    assert.equal(recent.undo('p0'), true);
    assert.equal(findPlayer('p0').life, 40);
    assert.equal(VL.undoEntry(st, 'p0', 1_000_000), null, 'the older change is not offered again');
    assert.equal(recent.undo('p0'), false, 'no falling back');
    assert.equal(findPlayer('p0').life, 40);
  });
});

test('seating: clearing the seats during the confirmation goes back to seating and keeps who starts', () => {
  const st = setup(4);
  st.startPlayerId = 'p2';
  game.beginConfirm('p2');
  const pids = st.table.seats.map((x) => x.pid);
  st.table.seats.forEach((x) => { x.pid = null; });
  game.seatingChanged();
  assert.equal(st.turn.status, 'seating');
  st.table.seats.forEach((x, i) => { x.pid = pids[i]; });
  game.beginConfirm(game.confirmFrom());
  assert.equal(st.turn.order[0], 'p2');

  // Mid-game the player on turn stays first.
  game.startTurns();
  game.stepTurn(1);
  game.beginConfirm(game.confirmFrom());
  st.table.seats[0].pid = null;
  game.seatingChanged();
  assert.equal(game.confirmFrom(), 'p3');
});

test('restore: the turn timer does not count the time the server was off', () => {
  const st = running(setup(2));
  const savedAt = Date.now() - 3600_000;
  st.turn.startedAt = savedAt - 30_000;
  st.turn.combatAt = savedAt - 10_000;
  game.resumeTurn(savedAt);
  assert.ok(Math.abs(Date.now() - st.turn.startedAt - 30_000) < 1000);
  assert.ok(Math.abs(Date.now() - st.turn.combatAt - 10_000) < 1000);
  st.turn.combatAt = 0;
  game.resumeTurn(savedAt);
  assert.equal(st.turn.combatAt, 0, 'not in combat');
});

test('saving: a stop while a save is being written keeps the latest state', async () => {
  const st = setup(2);
  st.round = 1;
  state.scheduleSave();
  // Stop at the moment the save starts writing.
  const real = fs.writeFile;
  const reached = new Promise((resolve) => {
    fs.writeFile = (...args) => { fs.writeFile = real; real(...args); resolve(); };
  });
  await reached;
  st.round = 2;
  state.flushSave();
  assert.equal(JSON.parse(fs.readFileSync(FILE, 'utf8')).round, 2);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(JSON.parse(fs.readFileSync(FILE, 'utf8')).round, 2, 'the older save does not come after it');
  assert.deepEqual(fs.readdirSync(dir), ['state.json'], 'no temporary files left');
  if (process.platform !== 'win32') assert.equal(fs.statSync(FILE).mode & 0o777, 0o600);
});

test('saving: a damaged file is kept and reported without its contents', () => {
  const { spawnSync } = require('child_process');
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'fortyfall-broken-'));
  const file = path.join(own, 'state.json');
  fs.writeFileSync(file, '{"token":"secret-token');
  try {
    const r = spawnSync(process.execPath, ['-e', "console.log(require('./server/state').store.state.phase)"], {
      cwd: path.join(__dirname, '..'), env: { ...process.env, STATE_FILE: file }, encoding: 'utf8',
    });
    assert.equal(r.stdout.trim(), 'lobby');
    assert.match(r.stderr, /could not be read \(damaged\)/);
    assert.ok(!r.stderr.includes('secret'));
    assert.equal(fs.readFileSync(`${file}.broken`, 'utf8'), '{"token":"secret-token');
  } finally {
    fs.rmSync(own, { recursive: true, force: true });
  }
});

test('counters and markers: one table for core and pages', () => {
  const p = { id: 'p1', poison: 9, tax: [2, 4], partner: true, counters: [{ id: 'c1', name: 'Energy', value: 3 }], blessing: true, cmd: {} };
  const state = { players: [p], settings: {}, markers: { monarch: 'p1', initiative: 'p2' } };
  const short = () => VL.counterRows(state, p).map((r) => [r.kind, r.key, r.value, r.step]);
  assert.deepEqual(short(), [['poison', '', 9, 1], ['tax', 1, 2, 2], ['tax', 2, 4, 2], ['ctr', 'c1', 3, 1]]);
  assert.deepEqual(VL.marksOf(state, p), ['monarch', 'blessing']);
  state.settings.parts = { cmd: false, poison: false, monarch: false };
  assert.deepEqual(short(), [['tax', 1, 2, 2], ['ctr', 'c1', 3, 1]]);
  assert.deepEqual(VL.markersOn(state), ['initiative', 'blessing']);
  // Every entry has its part, a switch in the console and its texts.
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'index.html'), 'utf8');
  for (const part of [...Object.values(VL.COUNTS).map((c) => c.part), ...Object.keys(VL.MARKERS)]) {
    assert.ok(VL.PARTS.includes(part), part);
    assert.ok(html.includes(`data-part="${part}"`), part);
  }
});

test('countsPoints: a goal with 0 starting life counts points, anything else counts life', () => {
  const st = state.freshState();
  st.settings.goal = 20;
  st.settings.startingLife = 0;
  assert.equal(VL.countsPoints(st), true);
  st.settings.startingLife = 40;
  assert.equal(VL.countsPoints(st), false);
  st.settings.startingLife = 0;
  st.settings.goal = null;
  assert.equal(VL.countsPoints(st), false);
});

test('formatName: built-in modes with a name of their own are translated, the others keep theirs', () => {
  const I18N = require('../public/i18n.js');
  global.I18N = I18N;
  try {
    I18N.setLang('de');
    assert.equal(VL.formatName({ id: 'brawl', name: 'Brawl (2 players)' }), 'Brawl (2 Spieler)');
    assert.equal(VL.formatName({ id: 'brawlmulti', name: 'Brawl (3 or more players)' }), 'Brawl (3 oder mehr Spieler)');
    assert.equal(VL.formatName({ id: 'commander', name: 'Commander (EDH)' }), 'Commander (EDH)');
    I18N.setLang('en');
    assert.equal(VL.formatName({ id: 'brawl', name: 'Brawl (2 players)' }), 'Brawl (2 players)');
  } finally {
    I18N.setLang('en');
    delete global.I18N;
  }
});
