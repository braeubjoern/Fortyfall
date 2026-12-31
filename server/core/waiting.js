// A console action that waits for the return to the table: dice, drawing the starting
// player or a new game, started by the game master who also plays on this device while
// no dashboard is connected and no player page of this device is shown (a page below
// the console stays connected but inert, and a hidden tab is not seen either). It is
// kept in memory only (never in the saved state) and runs shortly after such a page
// is shown or a dashboard connects, so the animation there is seen whole. The result
// is drawn only when it runs.
'use strict';

const VL = require('../../public/rules.js');
const { store, findPlayer, findWaiting } = require('./state');
const { sockets } = require('./clients');

const WAIT_MS = 600; // after a player page or dashboard is back, the action runs after this
const DICE = ['d6', 'd20', 'coin'];

let waiting = null; // the one waiting action, or null: { kind, dice, players, round, phase, timer, broadcast, io }
let displays = 0; // dashboards connected, as the last state sent knew it (view.js notes it)

const api = { waitMs: WAIT_MS }; // tests replace waitMs

// The player ids behind the login tokens of a device (like the tokens of the table).
function resolveTokens(tokens) {
  const state = store.state;
  const ids = [];
  for (const token of Array.isArray(tokens) ? tokens : []) {
    if (typeof token !== 'string' || !token) continue;
    const p = state.players.find((x) => x.token === token) || state.waiting.find((x) => x.token === token);
    if (p && !ids.includes(p.id)) ids.push(p.id);
  }
  return ids;
}

const exists = (id) => !!findPlayer(id) || !!findWaiting(id);

// The socket behind an id, over the hosts: the server and the phone app keep them in
// io.sockets (a Map in the hub, a namespace on the server), the core test wraps them.
function socketOf(io, sid) {
  if (!io || !sid) return null;
  const maps = [];
  if (io.sockets instanceof Map) maps.push(io.sockets);
  else if (io.sockets && io.sockets.sockets instanceof Map) maps.push(io.sockets.sockets);
  try {
    const ns = io.of && io.of('/');
    if (ns && ns.sockets instanceof Map) maps.push(ns.sockets);
  } catch { /* the hub has no of */ }
  for (const m of maps) {
    const s = m.get(sid);
    if (s) return s.socket && s.data === undefined ? s.socket : s;
  }
  return null;
}

// Whether a page is shown: it said so itself (socket.data.shown). A page that never
// sent the signal counts as shown while connected, and an unknown socket does too.
const isShown = (io, sid) => {
  const s = socketOf(io, sid);
  return !s || !s.data || s.data.shown !== false;
};

// A page of one of the waiting players is connected and shown.
function anyShown(w) {
  for (const [sid, pid] of sockets) if (w.players.includes(pid) && isShown(w.io, sid)) return true;
  return false;
}

// Whether the waiting action can still run: same round and phase, its players are
// still there, and for dice the dice part is still on.
function valid(w) {
  const state = store.state;
  if (!state || w.round !== state.round) return false;
  if (!w.players.some(exists)) return false; // all its players removed
  if (w.kind === 'rerollStart' && state.phase !== 'running') return false;
  if (w.phase === 'running' && state.phase !== 'running') return false; // back to the lobby
  if (w.kind === 'start' && state.phase === 'running') return false;
  if (w.kind === 'roll' && (!DICE.includes(w.dice) || !VL.partOn(state, 'dice'))) return false;
  return true;
}

function drop() {
  if (!waiting) return;
  clearTimeout(waiting.timer);
  waiting = null;
}

function run(w) {
  if (waiting !== w) return; // replaced or dropped in the meantime
  waiting = null;
  const game = require('./game'); // required here: game.js requires this module
  if (valid(w)) {
    if (w.kind === 'roll') game.roll(w.dice, 'gm');
    else if (w.kind === 'rerollStart') game.rerollStart();
    else game.startGame();
  }
  if (w.broadcast) w.broadcast();
}

// Run the waiting action a moment after its page is back, so that page has its first
// state and can show the whole animation.
function schedule() {
  if (!waiting || waiting.timer) return;
  const w = waiting;
  w.timer = setTimeout(() => run(w), api.waitMs);
  if (typeof w.timer.unref === 'function') w.timer.unref(); // the phone app has no Node.js
}

// Drops the waiting action when it can no longer run (prune in view.js, on every state).
api.prune = () => { if (waiting && !valid(waiting)) drop(); };

// After every state, and when a page tells it is shown or hidden: a shown page of
// one of the waiting players starts the countdown to run it. (A reconnect counts
// too: its page has sent nothing yet and so counts as shown.)
api.check = () => {
  api.prune();
  if (!waiting || waiting.timer) return;
  if (anyShown(waiting)) schedule();
};

// Dashboards connected (noted by view.js): a dashboard that connects runs the action.
api.noteDisplays = (n) => {
  if (typeof n === 'number') displays = n;
  if (waiting && displays > 0) {
    if (valid(waiting)) schedule();
    else drop();
  }
};

// Only one action waits at a time: without replace the new one is refused, with it
// the earlier one is dropped. Returns an error key, or null when it may go on.
// (A roll for the start or a rolling die is asked about in the console only; the
// server keeps its answers of today for them, err.rollRunning and the draw.)
api.gate = (data) => {
  if (!waiting) return null;
  if (!data || data.replace !== true) return 'err.actionWaiting';
  drop();
  return null;
};

// Keeps action ({ kind, dice? }) waiting when no dashboard is connected, the tokens
// belong to players of this device and none of their pages is shown right now (a
// shown page, also on another phone, sees the animation at once). A start (or
// restart) only waits when the starting player is drawn by the server and no turn
// timer needs seats by hand. Returns whether the action now waits (the result is
// drawn only when it runs).
api.start = (action, data, broadcast, io) => {
  const state = store.state;
  const players = resolveTokens(data && data.tokens);
  if (!players.length || displays > 0) return false;
  if ((action.kind === 'start' || action.kind === 'restart')
    && (state.settings.startMode !== 'auto' || state.settings.turnTimer > 0)) return false;
  if (action.kind === 'rerollStart' && (state.phase !== 'running' || !state.players.length)) return false;
  if (action.kind === 'roll' && (!DICE.includes(action.dice) || !VL.partOn(state, 'dice'))) return false;
  if (anyShown({ players, io })) return false; // already seen somewhere: run at once
  waiting = {
    kind: action.kind, dice: action.dice || null, players,
    round: state.round, phase: state.phase, timer: null, broadcast, io,
  };
  return true;
};

api.drop = drop;
api.current = () => (waiting ? { kind: waiting.kind, ...(waiting.dice && { dice: waiting.dice }) } : null);

module.exports = api;
module.exports.WAIT_MS = WAIT_MS;
