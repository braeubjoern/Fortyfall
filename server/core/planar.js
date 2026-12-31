// Planechase: the planar deck and die of a running game. The full deck stays in
// state.planar (saved with the game); view() is the only part the pages get.
'use strict';

const random = require('./random');
const VL = require('../../public/rules.js');
const host = require('./host');
const { store, findPlayer } = require('./state');
const { formatById } = require('./gamemodes');

// A mode of the group "other games" has no planes; a mode without a group may have them.
function magicOn(state) {
  if (!state || !state.settings) return false;
  const mode = formatById(state.settings.format);
  return !mode || mode.game !== 'other';
}

const on = (state) => !!state && VL.partOn(state, 'planechase') && magicOn(state);

function cardOf(row) {
  if (!row || typeof row !== 'object') return null;
  if (typeof row.id !== 'string' || !row.id) return null;
  if (row.kind !== 'plane' && row.kind !== 'phenomenon') return null;
  return { id: row.id, name: typeof row.name === 'string' ? row.name : '', kind: row.kind };
}

// The planes the host offers, each card once.
function planeCards() {
  let rows = [];
  try {
    rows = typeof host.planes === 'function' ? host.planes() : [];
  } catch (e) { /* no planes then */ }
  if (!Array.isArray(rows)) return [];
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const card = cardOf(row);
    if (!card || seen.has(card.id)) continue;
    seen.add(card.id);
    out.push(card);
  }
  return out;
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = random.int(i + 1);
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

// 10 cards per player, at most 40 and at most 2 phenomena per player.
function buildDeck(count) {
  const all = planeCards();
  const planes = all.filter((c) => c.kind === 'plane');
  const phenomena = all.filter((c) => c.kind === 'phenomenon');
  const maxPhenomena = Math.min(2 * count, phenomena.length);
  const size = Math.min(40, 10 * count, planes.length + maxPhenomena);
  if (size <= 0) return [];
  const taken = shuffle([...phenomena]).slice(0, Math.min(maxPhenomena, size));
  const rest = shuffle([...planes]).slice(0, size - taken.length);
  return shuffle([...taken, ...rest]);
}

// The saved deck in the state, or null when it is missing or does not fit.
function current(state) {
  const p = state && state.planar;
  if (!p || typeof p !== 'object' || !cardOf(p.card)) return null;
  return p;
}

// A new deck for the running game. Without a plane in it there is no deck:
// phenomena on top go to the bottom until a plane is open.
function start() {
  const state = store.state;
  if (!state) return null;
  if (state.phase !== 'running' || !on(state)) {
    state.planar = null;
    return null;
  }
  const deck = buildDeck(state.players.length);
  if (!deck.some((c) => c.kind === 'plane')) {
    state.planar = null;
    return null;
  }
  while (deck.length && deck[0].kind === 'phenomenon') deck.push(deck.shift());
  state.planar = {
    seq: 1, card: deck.shift(), deck, rolls: {}, owner: null, turns: VL.turnsOn(state), die: null, dieSeq: 0, chaos: null, chaosSeq: 0,
  };
  return null;
}

function clear() {
  if (store.state) store.state.planar = null;
  return null;
}

// A new turn: the rolls of the last turn no longer count.
function newTurn() {
  const state = store.state;
  const p = current(state);
  if (!p) return;
  p.rolls = {};
  p.owner = null;
  p.turns = VL.turnsOn(state);
}

// Who may act, and why not: an error key, or null. The game master may always act.
function canAct(state, by) {
  if (!state) return 'err.notPossible';
  if (!VL.partOn(state, 'planechase')) return 'err.partOff';
  if (!current(state) || state.phase !== 'running' || !magicOn(state)) return 'err.notPossible';
  if (!host.features || host.features.cards !== true) return 'err.notPossible';
  if (VL.winner(state)) return 'err.notPossible';
  if (by === 'gm') return null;
  const player = findPlayer(by);
  if (!player) return 'err.notPossible';
  if (VL.isDead(player, state)) return 'err.notPossible';
  if (VL.turnsOn(state)) {
    const active = VL.activePlayer(state);
    if (!active || active.id !== by) return 'err.notYourTurn';
  }
  return null;
}

// The player whose rolls are counted: a roll of the game master counts for the active player.
function effective(state, by) {
  if (by !== 'gm') return by;
  const active = VL.turnsOn(state) ? VL.activePlayer(state) : null;
  return active ? active.id : 'gm';
}

function countRoll(state, by) {
  const p = current(state);
  const who = effective(state, by);
  if (!p.rolls || typeof p.rolls !== 'object' || Array.isArray(p.rolls)) p.rolls = {};
  const timed = VL.turnsOn(state);
  // Without turns the count starts again when somebody else rolls.
  if (!timed && p.owner !== who) p.rolls = {};
  if (p.turns !== undefined && p.turns !== timed) p.rolls = {};
  p.rolls[who] = (p.rolls[who] || 0) + 1;
  p.owner = who;
  p.turns = timed;
}

// Rolls already made by the player who is up: the cost of the next roll.
function costOf(state, p) {
  const rolls = p.rolls && typeof p.rolls === 'object' && !Array.isArray(p.rolls) ? p.rolls : {};
  const timed = VL.turnsOn(state);
  if (p.turns !== undefined && p.turns !== timed) return 0;
  if (timed) {
    const active = VL.activePlayer(state);
    return active ? rolls[active.id] || 0 : 0;
  }
  return p.owner && (p.owner === 'gm' || findPlayer(p.owner)) ? rolls[p.owner] || 0 : 0;
}

// The open card goes to the bottom of the pile, the next one opens.
function travel(p) {
  p.deck = (Array.isArray(p.deck) ? p.deck : []).map(cardOf).filter(Boolean);
  p.deck.push(cardOf(p.card));
  p.card = p.deck.shift();
  p.seq = (Number.isInteger(p.seq) && p.seq > 0 ? p.seq : 1) + 1;
}

function triggerChaos(p, at) {
  const before = Number.isInteger(p.chaosSeq) ? p.chaosSeq : (p.chaos && Number.isInteger(p.chaos.id) ? p.chaos.id : 0);
  p.chaosSeq = before + 1;
  p.chaos = { id: p.chaosSeq, name: p.card.name || '', at };
}

// The planar die: 1 walk, 1 chaos, 4 blank. It does not touch state.roll.
// Returns an error key, or null. The lock is as in game.roll.
function roll(by) {
  const state = store.state;
  const err = canAct(state, by);
  if (err) return err;
  const p = current(state);
  if (p.card.kind === 'phenomenon') return 'planar.resolve';
  const at = roll.now();
  const prev = p.die;
  if (state.settings.animations !== false && prev && prev.until > at && prev.until - at <= VL.ROLL_LOCK_MS) return 'err.rollRunning';
  const face = random.int(1, 7);
  const kind = face === 1 ? 'walk' : face === 2 ? 'chaos' : 'blank';
  const player = by === 'gm' ? null : findPlayer(by);
  const before = Number.isInteger(p.dieSeq) ? p.dieSeq : (prev && Number.isInteger(prev.id) ? prev.id : 0);
  p.dieSeq = before + 1;
  p.die = {
    id: p.dieSeq, face: kind, by, name: player ? player.name : '', at,
    until: state.settings.animations === false ? 0 : at + VL.ROLL_LOCK_MS,
  };
  countRoll(state, by);
  if (kind === 'walk') travel(p);
  else if (kind === 'chaos') triggerChaos(p, at);
  return null;
}
roll.now = () => Date.now(); // the clock; tests replace it

// Travel on without a roll; no cost. Works also on an open phenomenon.
function planeswalk(by) {
  const err = canAct(store.state, by);
  if (err) return err;
  travel(current(store.state));
  return null;
}

// Trigger the chaos of the open plane without a roll; no cost. A phenomenon has none to trigger.
function chaos(by) {
  const err = canAct(store.state, by);
  if (err) return err;
  const p = current(store.state);
  if (p.card.kind === 'phenomenon') return 'planar.resolve';
  triggerChaos(p, roll.now());
  return null;
}

function dieOf(die) {
  if (!die || typeof die !== 'object') return null;
  if (!['walk', 'chaos', 'blank'].includes(die.face)) return null;
  return {
    id: Number.isInteger(die.id) ? die.id : 0, face: die.face,
    by: typeof die.by === 'string' ? die.by : '', name: typeof die.name === 'string' ? die.name : '',
    at: Number.isFinite(die.at) ? die.at : 0, until: Number.isFinite(die.until) ? die.until : 0,
  };
}

function chaosOf(entry) {
  if (!entry || typeof entry !== 'object') return null;
  return {
    id: Number.isInteger(entry.id) ? entry.id : 0,
    name: typeof entry.name === 'string' ? entry.name : '',
    at: Number.isFinite(entry.at) ? entry.at : 0,
  };
}

// What the pages see of the deck: the open card only, never the pile.
function view() {
  const state = store.state;
  if (!state || state.phase !== 'running' || !on(state)) return null;
  if (!host.features || host.features.cards !== true) return null;
  const p = current(state);
  if (!p) return null;
  const active = VL.activePlayer(state);
  const cost = costOf(state, p);
  return {
    seq: Number.isInteger(p.seq) && p.seq > 0 ? p.seq : 1,
    card: cardOf(p.card),
    left: (Array.isArray(p.deck) ? p.deck : []).map(cardOf).filter(Boolean).length,
    cost, rolls: cost,
    by: active ? active.id : null,
    die: dieOf(p.die),
    chaos: chaosOf(p.chaos),
  };
}

module.exports = { start, clear, newTurn, roll, planeswalk, chaos, view };
