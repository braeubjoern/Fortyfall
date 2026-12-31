// Game rules on store.state: turns, life totals (Two-Headed Giant: a team shares one life total),
// commander damage, starting and leaving.
'use strict';

const random = require('./random');
const VL = require('../../public/rules.js');
const { store, freshTurn, findPlayer, seatWaiting, syncSeats } = require('./state');
const recent = require('./recent');
const recap = require('./recap');
const waiting = require('./waiting');
const planar = require('./planar');
const { applyFormat } = require('./gamemodes');

// ---------------------------------------------------------------- turns

// After the start player is known: ask the players to confirm the order, or wait for the game master to seat everybody.
function initTurns() {
  const state = store.state;
  state.turn = freshTurn();
  planar.newTurn(); // a new turn order: the planar rolls start again
  if (state.phase !== 'running' || !VL.turnsOn(state)) return;
  if (!state.startPlayerId) return; // turns begin once the starting player is drawn
  if (VL.seatingComplete(state)) beginConfirm(state.startPlayerId);
  else state.turn.status = 'seating';
}

// Fix the order clockwise from startId and let the players confirm it, starting with startId.
function beginConfirm(startId) {
  const t = store.state.turn;
  t.order = VL.orderFrom(store.state, startId);
  t.status = 'confirm';
  t.confirmed = 0;
  t.active = 0;
  t.issue = null;
}

// A new turn (or a timer restart): the clock starts from now, outside the combat phase.
function restartClock(t) {
  t.startedAt = Date.now();
  t.combatAt = 0;
}

// Combat phase: the turn timer stands still (combatAt = when it was paused) until combat ends;
// then the paused time is added to the turn.
function setCombat(on) {
  const t = store.state.turn;
  const now = Date.now();
  if (on && !t.combatAt) t.combatAt = now;
  if (!on && t.combatAt) {
    t.startedAt += now - t.combatAt;
    t.combatAt = 0;
  }
}

const isActive = (id) => {
  const t = store.state.turn;
  return t.status === 'running' && t.order[t.active] === id;
};

function startTurns() {
  const t = store.state.turn;
  t.status = 'running';
  t.active = -1;
  stepTurn(1, true); // the first one in the order who is still in the game
  t.number = t.number || 1;
}

// Pass the turn to the next (or previous) player who is still in the game. first: the start of the game,
// which is no turn of the time limit.
function stepTurn(dir, first = false) {
  const t = store.state.turn;
  const n = t.order.length;
  if (t.status !== 'running' || !n) return;
  store.state.shared.storm = 0; // a new turn starts the spells again
  let i = t.active;
  for (let k = 0; k < n; k++) {
    i = (i + dir + n) % n;
    const p = findPlayer(t.order[i]);
    if (p && !VL.isDead(p, store.state)) break;
  }
  if (dir > 0 && i <= t.active) t.number += 1;
  if (dir < 0 && i >= t.active) t.number = Math.max(1, t.number - 1);
  t.active = i;
  restartClock(t);
  planar.newTurn(); // a new turn: the planar rolls of this player start again
  countExtra(dir, first);
}

// The time limit of the game (clock): after time is up the turn that runs is finished, then five extra turns.
// clock.extra: null until the first step after time is up, then 1..5 for the extra turns begun, 6 when the last one ended.
function countExtra(dir, first) {
  const c = store.state.clock;
  if (!c || first || c.endsAt == null || Date.now() < c.endsAt) return;
  if (dir > 0) c.extra = Math.min(6, (c.extra ?? 0) + 1);
  else if (typeof c.extra === 'number') c.extra = c.extra > 1 ? c.extra - 1 : null;
}

// The time limit from the game master's setting (matchTime), counted from the start of a running game.
function setClockLimit() {
  const state = store.state;
  const min = VL.optOf(state, 'matchTime');
  const start = state.history && state.history.startedAt ? state.history.startedAt : Date.now();
  state.clock = { endsAt: min > 0 ? start + min * 60000 : null, extra: null, goOn: !!(state.clock && state.clock.goOn) };
}

// The answer to the time-up question (VL.clockAsk) that the game goes on: it is not asked again. The game is ended
// by admin:toLobby and player:clock (goOn false), not here. Returns an error key, or null.
function clockGoOn() {
  const { state } = store;
  if (!VL.clockAsk(state, Date.now())) return 'err.notPossible';
  state.clock.goOn = true;
  return null;
}

// Who an order to confirm starts with: once turns have been played, whoever is on turn (play goes on
// with them), before that the starting player.
function confirmFrom() {
  const t = store.state.turn;
  return t.number > 0 && findPlayer(t.order[t.active]) ? t.order[t.active] : store.state.startPlayerId;
}

// The seating changed: an order that is being confirmed has to be confirmed again, once everybody has a seat.
function seatingChanged() {
  const t = store.state.turn;
  if (t.status !== 'confirm') return;
  if (VL.seatingComplete(store.state)) beginConfirm(confirmFrom());
  else t.status = 'seating'; // keeps the order: confirmFrom() still knows who was on turn
}

// Seats the players without a seat in the empty seats clockwise, in the order they joined; seats given by hand stay.
function autofillSeats() {
  const state = store.state;
  const seated = new Set(state.table.seats.map((x) => x.pid));
  const free = state.players.filter((p) => !seated.has(p.id));
  for (const seat of VL.seatOrder(state.table)) if (!seat.pid && free.length) state.table.seats[seat.index].pid = free.shift().id;
}

// A session saved at savedAt goes on: the time the server was off does not count for the turn timer.
function resumeTurn(savedAt) {
  const t = store.state.turn;
  const off = Math.max(0, Date.now() - savedAt);
  if (t.startedAt) t.startedAt += off;
  if (t.combatAt) t.combatAt += off;
  if (store.state.clock && store.state.clock.endsAt != null) store.state.clock.endsAt += off; // the time off does not count
}

// ---------------------------------------------------------------- life
// The players whose life changes together with p's: the whole team in Two-Headed Giant, else p alone.
function lifeGroup(p) {
  const state = store.state;
  if (!state.settings.sharedLife || !p.team) return [p];
  return state.players.filter((q) => q.team === p.team);
}
const fitLife = (n) => Math.min(VL.LIFE_MAX, Math.max(VL.lifeMin(store.state), n));
// Score changes with an actor `by` (a player id or 'gm') are recorded in state.recent; without one
// (undo, rules that follow from another change) they are not.
// Life stays between VL.lifeMin and VL.LIFE_MAX (0 with a goal or belowZero off); the change recorded is the one
// that was applied. Returns that change.
function addLife(p, delta, by, group, { drain, src } = {}) {
  const first = p.life;
  for (const q of lifeGroup(p)) q.life = fitLife(q.life + delta);
  delta = p.life - first;
  if (by) recent.record({ pid: p.id, kind: 'life', delta, by, group, drain, src });
  return delta;
}
// belowZero switched off while the game runs: nobody stays below the lowest life total. Not recorded.
function liftLife() {
  const min = VL.lifeMin(store.state);
  for (const p of store.state.players) if (p.life < min) p.life = min;
}
function setLife(p, value, by) {
  value = fitLife(value);
  const delta = value - p.life;
  for (const q of lifeGroup(p)) q.life = value;
  if (by) recent.record({ pid: p.id, kind: 'life', delta, by });
}
// Team mates take the team's life total (lowest current value), e.g. after a team change.
function syncSharedLife() {
  if (!store.state.settings.sharedLife) return;
  for (const p of store.state.players) {
    const group = lifeGroup(p);
    const v = Math.min(...group.map((q) => q.life));
    for (const q of group) q.life = v;
  }
}

function resetScores() {
  const state = store.state;
  for (const p of state.players) {
    p.life = state.settings.startingLife;
    p.cmd = {};
    p.cmdFree = {};
    p.poison = 0;
    p.tax = [0, 0];
    p.conceded = false;
    p.blessing = false;
    p.energy = 0;
    p.experience = 0;
    p.out = false;
    for (const c of p.counters) c.value = 0; // own counters stay for the next game
  }
  state.shared = { dayNight: null, storm: 0 };
  recent.clear();
  recap.clear();
  clearAttacks();
}

// ---------------------------------------------------------------- poison, commander tax, own counters

// An error key when the part is off in this game, else null.
const partOff = (part) => (VL.partOn(store.state, part) ? null : 'err.partOff');

const MAX_COUNTERS = 3;
const MAX_COUNTER_NAME = 16;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Poison, energy and experience: fixed counters per player, each with its own max (VL.COUNTS[kind]).
function changeValue(p, kind, delta, by) {
  const before = p[kind] || 0;
  p[kind] = clamp(before + delta, 0, VL.COUNTS[kind].max);
  if (by) recent.record({ pid: p.id, kind, delta: p[kind] - before, by });
}

// Commander tax of the player's own commander (slot 2 only with two commanders). It never changes life.
function changeTax(p, slot, delta, by) {
  if (slot === 2 && !p.partner) return;
  const i = slot === 2 ? 1 : 0;
  const before = p.tax[i];
  p.tax[i] = clamp(before + delta, 0, VL.COUNTS.tax.max);
  if (by) recent.record({ pid: p.id, kind: 'tax', delta: p.tax[i] - before, slot, by });
}

// Returns an error key, or null when the counter was added.
function addCounter(p, name) {
  if (typeof name !== 'string') return 'err.counterName';
  const n = name.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim();
  if (!n || Array.from(n).length > MAX_COUNTER_NAME) return 'err.counterName';
  if (p.counters.length >= MAX_COUNTERS) return 'err.counterMax';
  p.counters.push({ id: random.hex(4), name: n, value: 0 });
  return null;
}

function changeCounter(p, counterId, delta, by) {
  const c = p.counters.find((x) => x.id === counterId);
  if (!c) return;
  const before = c.value;
  c.value = clamp(before + delta, 0, VL.COUNTS.ctr.max);
  if (by) recent.record({ pid: p.id, kind: 'ctr', delta: c.value - before, ctrId: c.id, by });
}

// A change of one of the counters above (kind as in VL.COUNTS); at: { slot } for the tax, { ctrId } for an own counter.
function changeCount(p, kind, delta, { slot, ctrId } = {}, by) {
  if (kind === 'tax') changeTax(p, slot, delta, by);
  else if (kind === 'ctr') changeCounter(p, ctrId, delta, by);
  else changeValue(p, kind, delta, by);
}

// Also drops the recorded changes to that counter: they can no longer be shown or undone.
function removeCounter(p, counterId) {
  p.counters = p.counters.filter((x) => x.id !== counterId);
  store.state.recent = store.state.recent.filter((e) => !(e.pid === p.id && e.ctrId === counterId));
}

// slot 2 = the opponent's second commander (only if that opponent plays two).
function changeCmd(target, fromId, delta, slot = 1, by, group) {
  const life = store.state.settings.cmdAffectsLife;
  const { delta: applied, lost } = applyCmd(target, fromId, delta, slot, life);
  if (by) recent.record({ pid: target.id, kind: 'cmd', delta: applied, lost, from: fromId, slot, life, by, group });
}
// Changes the damage and, with life = true, life by the opposite amount. Returns the damage change applied and
// lost: the life really taken, same sign as the damage (less when life hit its limit at 0). lifeChange (undo
// only) gives the life change instead, so an undo gives back exactly what was taken.
function applyCmd(target, fromId, delta, slot, life, lifeChange) {
  const from = findPlayer(fromId);
  if (!from || fromId === target.id) return { delta: 0 };
  if (slot === 2 && !from.partner) return { delta: 0 };
  const vals = target.cmd[fromId] || [0, 0];
  const before = vals[slot - 1];
  const after = clamp(before + delta, 0, VL.COUNTS.cmd.max);
  if (after === before) return { delta: 0 };
  const d = after - before;
  vals[slot - 1] = after;
  if (vals[0] || vals[1]) target.cmd[fromId] = vals;
  else delete target.cmd[fromId]; // no damage left from this opponent
  // Damage that took no life (life stopped at its minimum) is counted down first, so it never gives life back.
  target.cmdFree ||= {}; // may be missing in a state saved by an older version
  const free = (target.cmdFree[fromId] ||= [0, 0]);
  let lost;
  if (life) lost = -addLife(target, lifeChange === undefined ? (d > 0 ? -d : -d - Math.min(free[slot - 1], -d)) : lifeChange);
  const taken = life ? lost : 0;
  free[slot - 1] = clamp(free[slot - 1] + d - taken, 0, after);
  if (free[0] || free[1]) target.cmdFree[fromId] = free;
  else delete target.cmdFree[fromId];
  return { delta: d, lost };
}

// Undo of a recorded change (recent.undo): the opposite delta, without recording it. Clamping applies
// as usual, so a value someone else changed in between never goes past its limits. Commander damage
// gives life back only if the damage had taken life (entry.life), whatever the setting is now.
// Returns false if nothing changed: the player or the counter is gone, or the value was reset since.
function revert(e) {
  const p = findPlayer(e.pid);
  const count = VL.COUNTS[e.kind]; // life has none
  if (!p || (count && !VL.partOn(store.state, count.part))) return false; // a part that is off: nothing to undo
  const values = () => JSON.stringify([p.life, p.cmd, p.poison, p.tax, p.counters, p.energy, p.experience]);
  const before = values();
  if (e.kind === 'life') addLife(p, -e.delta);
  else if (e.kind === 'cmd') applyCmd(p, e.from, -e.delta, e.slot, e.life, e.lost);
  else changeCount(p, e.kind, -e.delta, { slot: e.slot, ctrId: e.ctrId });
  // The attacker took markers with this attack: back to the defender, unless they have moved on since.
  const changed = values() !== before;
  return returnMarkers(e) || changed;
}

// Gives back the markers that moved with a change, unless they have moved on since. Returns whether one did.
function returnMarkers(e) {
  let changed = false;
  for (const [kind, m] of Object.entries(e.markers || {})) {
    const [to, from] = typeof m === 'string' ? [m, e.pid] : [m.to, m.from]; // a string: entries from before
    if (store.state.markers[kind] === to) { setMarker(kind, from); changed = true; }
  }
  return changed;
}

// Switch between one and two commanders. Switching back to one drops the damage counted for the
// second commander, as if it had been counted down (life comes back when it was subtracted).
function setPartner(p, on) {
  p.partner = !!on;
  if (p.partner) return;
  p.tax[1] = 0;
  for (const q of store.state.players) {
    const vals = q.cmd[p.id];
    const v = vals ? vals[1] : 0;
    if (!v) continue;
    vals[1] = 0; // applyCmd refuses slot 2 now that p plays one commander
    if (!vals[0]) delete q.cmd[p.id];
    const free = q.cmdFree && q.cmdFree[p.id];
    if (store.state.settings.cmdAffectsLife) addLife(q, v - (free ? free[1] : 0)); // the part that took no life gives nothing back
    if (free) {
      free[1] = 0;
      if (!free[0]) delete q.cmdFree[p.id];
    }
  }
  pruneAttacks();
}

// ---------------------------------------------------------------- each opponent loses life

const DRAIN_MAX = 99;
const DRAIN_GAINS = ['none', 'once', 'sum'];

// Every opponent of p still in the game loses n life; p gains nothing, n once, or as much as they lost
// together. One undo group of p. Returns an error key or null.
function drain(p, n, gain) {
  if (store.state.phase !== 'running' || outOfGame(p)) return 'err.notPossible';
  if (partOff('drain')) return 'err.partOff';
  if (!Number.isInteger(n) || n < 1 || n > DRAIN_MAX || !DRAIN_GAINS.includes(gain)) return 'err.notPossible';
  const targets = VL.opponentsOf(store.state, p); // before anyone loses life: a whole team loses for each player
  const group = random.hex(4);
  let lost = 0; // an opponent whose life stops at its limit lost less than n
  for (const o of targets) lost += -addLife(o, -n, p.id, group, { drain: true });
  if (gain === 'sum') addLife(p, lost, p.id, group, { drain: true });
  else if (gain === 'once') addLife(p, n, p.id, group, { drain: true });
  return null;
}

// ---------------------------------------------------------------- conceding

// p gives up (or takes it back). As when a player leaves a game of Magic, their turn ends and their
// markers go to the player on turn; without turn tracking the markers become free. In Two-Headed Giant
// the whole team is out, so this counts for the team mates too.
function concede(p, on) {
  const state = store.state;
  if (VL.concedeState(p, state) !== (on ? 'on' : 'off')) return 'err.notPossible';
  p.conceded = !!on;
  if (on) passOn(p);
  return null;
}

// p is out for good: their turn passes on and their markers go to the player on turn. Without turn tracking
// the markers become free. In Two-Headed Giant the whole team is out, so the team mates count too.
function passOn(p) {
  const state = store.state;
  if (VL.winner(state)) return;
  const t = state.turn;
  const out = (VL.teamOf(p, state) || [p]).map((q) => q.id);
  if (t.status === 'running' && out.includes(t.order[t.active])) stepTurn(1);
  const next = VL.activePlayer(state);
  for (const kind of MARKERS) if (out.includes(state.markers[kind])) setMarker(kind, next && !VL.isDead(next, state) ? next.id : null);
}

// Markers of players who are out now (by life, poison or commander damage, once confirmed) go to the player on
// turn, or to nobody without turn tracking. The turn stays where it is. The newest change of that player or team
// records the move, so undo gives the marker back (revert). Runs after every change (see settled below).
function settleMarkers() {
  const state = store.state;
  if (VL.winner(state)) return;
  const next = VL.activePlayer(state);
  for (const kind of MARKERS) {
    const holder = findPlayer(state.markers[kind]);
    if (!holder || !VL.isDead(holder, state)) continue;
    const to = next && !VL.isDead(next, state) ? next.id : null;
    setMarker(kind, to);
    const team = (VL.teamOf(holder, state) || [holder]).map((q) => q.id); // a shared life total may have been changed at a team mate
    const e = state.recent.filter((x) => team.includes(x.pid)).pop();
    if (e) (e.markers ||= {})[kind] = { to, from: holder.id };
  }
}
// The exported version of a change also settles the markers. Inside this module the plain functions are used,
// so one change settles once (an attack moves the markers itself, to the attacker, in answerAttack).
const settled = (fn) => (...args) => {
  const result = fn(...args);
  settleMarkers();
  return result;
};

// Confirms (or takes back) that p is out, for the confirmOut option: they would lose, and are out only once they say so.
// Returns an error key or null. In Two-Headed Giant the whole team is out with the one who confirms.
function setOut(p, on) {
  const state = store.state;
  if (on ? !VL.outOpen(p, state) : !p.out) return 'err.notPossible';
  for (const q of VL.teamOf(p, state) || [p]) q.out = !!on;
  if (on) passOn(p);
  return null;
}

// A player who would no longer lose (healed, undone) or after the option is switched off is not out any more,
// so a later loss has to be confirmed again.
function resetOut() {
  const state = store.state;
  const on = VL.optOf(state, 'confirmOut');
  for (const p of state.players) if (p.out && (!on || !VL.wouldLose(p, state))) p.out = false;
}

// ---------------------------------------------------------------- direct attacks
// An open attack waits in state.attacks until the defender says how much of it they block (or it is
// withdrawn). Answering applies the rest through addLife/changeCmd as one undo group of the defender.

const ATTACK_MAX = 99;

// Two players of the same team in Two-Headed Giant.
const teamMates = (a, b) => store.state.settings.sharedLife && !!a.team && a.team === b.team;

// Eliminated players and a finished game take no part in attacks.
const outOfGame = (p) => VL.isDead(p, store.state) || !!VL.winner(store.state);

// The attack button needs room: with three or more players on one device it is off for everybody. The setting itself
// stays and counts again when there are fewer.
const ATTACK_SEATS = 2;
function attackLocked() {
  const count = new Map();
  for (const { device } of store.state.players) if (device) count.set(device, (count.get(device) || 0) + 1);
  return [...count.values()].some((n) => n > ATTACK_SEATS);
}
const attacksOn = () => !partOff('attack') && !attackLocked();

// Returns an error key, or null when the attack was opened. from, to: player ids.
function attack(from, to, dmg, cmd, slot) {
  const state = store.state;
  const a = findPlayer(from);
  const d = findPlayer(to);
  if (partOff('attack')) return 'err.partOff';
  if (cmd > 0 && partOff('cmd')) return 'err.partOff';
  if (!attacksOn() || state.phase !== 'running' || !a || !d || a === d || teamMates(a, d)) return 'err.notPossible';
  if (outOfGame(a) || outOfGame(d)) return 'err.notPossible';
  if (!Number.isInteger(dmg) || dmg < 1 || dmg > ATTACK_MAX) return 'err.notPossible';
  if (!Number.isInteger(cmd) || cmd < 0 || cmd > dmg) return 'err.notPossible';
  if (slot !== 1 && !(slot === 2 && a.partner)) return 'err.notPossible';
  if (state.attacks.some((x) => x.from === from && x.to === to)) return 'err.attackOpen';
  state.attacks.push({ id: random.hex(4), from, to, dmg, cmd, slot, at: Date.now(), cancel: false });
  if (isActive(from) && VL.canPause(state)) setCombat(true); // the clock waits until it is settled
  return null;
}

// block: of the normal part (dmg − cmd), blockCmd: of the commander part. by: the defender's id or 'gm'.
// Returns an error key, or null when applied. A second answer finds no attack and is refused.
function answerAttack(id, block, blockCmd, by) {
  const state = store.state;
  const at = state.attacks.find((x) => x.id === id);
  if (!at) return 'err.notPossible';
  if (!Number.isInteger(block) || block < 0 || block > at.dmg - at.cmd) return 'err.notPossible';
  if (!Number.isInteger(blockCmd) || blockCmd < 0 || blockCmd > at.cmd) return 'err.notPossible';
  const d = findPlayer(at.to);
  if (!d || !findPlayer(at.from) || (at.slot === 2 && !findPlayer(at.from).partner)) {
    withdrawAttack(id);
    return 'err.notPossible';
  }
  withdrawAttack(id);
  const group = random.hex(4);
  const counts = !partOff('cmd'); // switched off while the attack was open: damage like any other
  const cmd = counts ? at.cmd - blockCmd : 0;
  const normal = at.dmg - at.cmd - block + (counts ? 0 : at.cmd - blockCmd);
  if (normal > 0) addLife(d, -normal, by, group, { src: at.from });
  if (cmd > 0) changeCmd(d, at.from, cmd, at.slot, by, group);
  // Combat damage to the monarch or the player with the initiative gives that marker to the attacker.
  // The first entry of the attack keeps which markers moved, so undoing the attack gives them back (revert).
  if (normal > 0 || cmd > 0) {
    const e = state.recent.find((x) => x.group === group);
    for (const kind of MARKERS) {
      if (state.markers[kind] !== d.id) continue;
      setMarker(kind, at.from);
      if (e) (e.markers ||= {})[kind] = { to: at.from, from: d.id };
    }
  }
  return null;
}

// The defender asks to cancel an attack (cancel: true). Only the attacker can accept (withdraw) or
// decline (keepAttack); meanwhile the defender can still answer with a block.
function askCancelAttack(id, by) {
  const at = store.state.attacks.find((x) => x.id === id);
  if (!at || at.to !== by || at.cancel) return 'err.notPossible';
  at.cancel = true;
  return null;
}

function keepAttack(id, by) {
  const at = store.state.attacks.find((x) => x.id === id);
  if (!at || at.from !== by || !at.cancel) return 'err.notPossible';
  at.cancel = false;
  return null;
}

// Once the last attack of the active player is settled, the combat phase ends and the clock goes on.
function keepAttacks(keep) {
  const state = store.state;
  const own = (list) => list.some((x) => isActive(x.from));
  const before = own(state.attacks);
  state.attacks = state.attacks.filter(keep);
  if (before && !own(state.attacks)) setCombat(false);
}

function withdrawAttack(id) {
  keepAttacks((x) => x.id !== id);
}

function clearAttacks() {
  store.state.attacks = [];
}

// Drops the attacks that no longer fit: a player left or is out, the game has a winner, they became
// team mates, the attacker has one commander again, or the mode is off. Runs before every broadcast.
function pruneAttacks() {
  const state = store.state;
  if (!state.attacks || !state.attacks.length) return;
  const on = attacksOn();
  keepAttacks((x) => {
    const a = findPlayer(x.from);
    const d = findPlayer(x.to);
    return on && state.phase === 'running' && a && d && !teamMates(a, d) && (x.slot !== 2 || a.partner)
      && !outOfGame(a) && !outOfGame(d);
  });
}

// ---------------------------------------------------------------- game flow

// Draws a start player at random.
function drawStartPlayer() {
  const players = store.state.players;
  return players[random.int(players.length)].id;
}

// Everybody rolls a d20 for the start. One player alone needs no roll.
function beginStartRoll() {
  const { state } = store;
  state.startPlayerId = null;
  const ids = state.players.map((p) => p.id);
  state.startRoll = { rolls: {}, among: ids, open: ids, tie: false, since: roll.now(), doneAt: null };
  settleStartRoll();
}

// The roll of a player. Returns an error key or null.
function startRoll(pid) {
  const r = store.state.startRoll;
  if (store.state.phase !== 'running' || !r || r.doneAt !== null || !r.open.includes(pid)) return 'err.notPossible';
  r.rolls[pid] = { result: ROLL_KINDS.d20(), at: roll.now() };
  r.open = r.open.filter((id) => id !== pid);
  settleStartRoll();
  return null;
}

// Once nobody has to roll any more: the highest result begins. After a tie for it only those players roll again,
// the others are out of it (their old roll must not win then).
function settleStartRoll() {
  const { state } = store;
  const r = state.startRoll;
  if (!r || r.doneAt !== null) return;
  if (!r.among.length || (r.open.length && r.among.length > 1)) return;
  const best = Math.max(...r.among.map((id) => (r.rolls[id] ? r.rolls[id].result : 0)));
  const first = r.among.length > 1 ? r.among.filter((id) => r.rolls[id].result === best) : r.among;
  if (first.length > 1) {
    Object.assign(r, { among: first, open: first, tie: true, since: roll.now() });
    return;
  }
  Object.assign(r, { open: [], doneAt: roll.now() });
  state.startPlayerId = first[0];
  initTurns();
}

const ROLL_KINDS = { d6: () => random.int(1, 7), d20: () => random.int(1, 21), coin: () => (random.int(2) ? 'heads' : 'tails') };

// Rolls a die or flips the coin for a player id, 'gm' or 'table' and stores it as state.roll (with the player's name).
// Returns null for an unknown kind. The id grows with every roll, also across restarts.
// Returns an error key when the dice are off or a roll is still running (state.roll.until).
function roll(kind, by) {
  if (typeof kind !== 'string' || !Object.hasOwn(ROLL_KINDS, kind)) return null;
  const off = partOff('dice');
  if (off) return off;
  const at = roll.now();
  const prev = store.state.roll;
  if (prev && prev.until > at && prev.until - at <= VL.ROLL_LOCK_MS) return 'err.rollRunning';
  const id = Math.max(prev ? prev.id + 1 : 0, at);
  const until = store.state.settings.animations === false ? 0 : at + VL.ROLL_LOCK_MS;
  store.state.roll = { id, kind, result: ROLL_KINDS[kind](), by, at, until };
  const p = by === 'gm' ? null : findPlayer(by);
  if (p) store.state.roll.name = p.name; // shown even after the player left
  return store.state.roll;
}
roll.now = () => Date.now(); // the clock; tests replace it

const MARKERS = Object.keys(VL.MARKERS).filter((k) => VL.MARKERS[k].one);

// City's blessing: any number of players can have it. Returns an error key or null.
function setBlessing(p, on) {
  const off = partOff('blessing');
  if (off) return off;
  p.blessing = !!on;
  return null;
}

// The values of the whole table (state.shared), changed by any player or the game master.
// Returns an error key or null. One function per kind; value is what the page sent.
const SHARED = {
  // Spells of this turn: +1, -1 (kept between 0 and 999) or 0 to start again.
  storm: (value, shared) => {
    if (value === 0) shared.storm = 0;
    else if (value === 1 || value === -1) shared.storm = Math.min(999, Math.max(0, shared.storm + value));
    else return 'err.notPossible';
    return null;
  },
  // Neither (null), day or night; the game master may correct a mistake, so any of the three can follow.
  dayNight: (value, shared) => {
    if (value !== null && value !== 'day' && value !== 'night') return 'err.notPossible';
    shared.dayNight = value;
    return null;
  },
};
function setShared(kind, value) {
  if (typeof kind !== 'string' || !Object.hasOwn(SHARED, kind) || store.state.phase !== 'running') return 'err.notPossible';
  return partOff(kind) || SHARED[kind](value, store.state.shared);
}

// Gives a marker to a player, or to nobody (pid null).
function setMarker(kind, pid) {
  store.state.markers[kind] = pid;
}

function clearMarkers() {
  for (const kind of MARKERS) setMarker(kind, null);
}

// Keeps the game just won for its match. A decided match starts again with no wins. Called before the scores reset.
function keepWin() {
  const state = store.state;
  if (VL.optOf(state, 'bestOf') <= 1) return;
  if (VL.matchWinner(state)) { state.match.wins = {}; return; }
  const won = VL.winner(state);
  if (won) {
    const key = VL.sideKeyOf(won);
    state.match.wins[key] = (state.match.wins[key] || 0) + 1;
  }
}

// Draws the starting player again (or, with the roll for the start, starts that roll
// again). Returns an error key or null.
function rerollStart() {
  const state = store.state;
  if (state.phase !== 'running' || !state.players.length) return 'err.notRunning';
  const again = state.settings.startMode === 'roll' && !!state.startPlayerId;
  state.round += 1;
  state.startRoll = null;
  state.startPlayerId = again ? null : drawStartPlayer();
  initTurns();
  if (again) beginStartRoll();
  return null;
}

function startGame() {
  const state = store.state;
  if (state.players.length === 0 && state.waiting.length === 0) return 'err.noPlayers';
  waiting.drop(); // a new game: nothing waits for the old one
  keepWin();
  seatWaiting(); // the guests who waited for a game join this one
  if (!(state.settings.turnTimer > 0)) autofillSeats(); // without a turn timer everybody gets a seat at the start
  state.next = null;
  resetScores();
  clearMarkers();
  // With 'manual' the game master draws (or the table decides) later, with 'roll' the players do it.
  state.startPlayerId = state.settings.startMode === 'auto' ? drawStartPlayer() : null;
  state.startRoll = null;
  state.goal = state.settings.goal ?? null; // kept for this game (VL.goalOf)
  state.phase = 'running';
  state.round += 1;
  const minutes = VL.optOf(state, 'matchTime');
  state.clock = { endsAt: minutes > 0 ? Date.now() + minutes * 60000 : null, extra: null };
  initTurns();
  if (state.settings.startMode === 'roll') beginStartRoll();
  planar.start(); // a new game makes a new planar deck (null when the part is off)
  recap.start();
  return null;
}

// Back to the lobby with the same players.
function toLobby() {
  waiting.drop();
  const { state } = store;
  keepWin(); // the game that is over counts for its match, while it is still running
  seatWaiting(); // the guests of the next one take their seats before the life is set again
  state.next = null;
  state.phase = 'lobby';
  state.startPlayerId = null;
  state.startRoll = null;
  state.turn = freshTurn();
  state.clock = { endsAt: null, extra: null };
  resetScores();
  clearMarkers();
  planar.clear();
}

// Starts at once with the defaults of a mode (Quickplay, and the table view's own start). Language, look and the
// server's own settings stay as they are.
function startWith(format) {
  const { settings, players } = store.state;
  applyFormat(settings, format); // life, shared life, goal, steps and parts
  Object.assign(settings, { cmdAffectsLife: true, turnTimer: null });
  if (settings.startMode === 'manual') settings.startMode = 'roll'; // nobody is there to draw
  if (format.shared) players.forEach((p) => { p.team = null; });
  pairTeams();
  return startGame();
}

// Teams of two in the order they joined, for a game without a game master. Teams somebody set stay.
function pairTeams() {
  const { settings, players } = store.state;
  if (!settings.sharedLife || players.length % 2 || players.some((p) => p.team)) return;
  players.forEach((p, i) => { p.team = Math.floor(i / 2) + 1; });
}

// Removes a player from the game: commander damage, seat and place in the turn order go with them.
function removePlayer(id) {
  const state = store.state;
  const gone = state.players.find((p) => p.id === id);
  state.players = state.players.filter((p) => p.id !== id);
  state.waiting = state.waiting.filter((p) => p.id !== id); // a guest who waits is gone too
  // The wins of a side go with its last player; a team keeps them while a teammate stays.
  if (gone) {
    const key = VL.sideKeyOf({ team: gone.team, players: [gone] });
    if (!state.players.some((q) => VL.sideKeyOf({ team: q.team, players: [q] }) === key)) delete state.match.wins[key];
  }
  for (const p of state.players) { delete p.cmd[id]; if (p.cmdFree) delete p.cmdFree[id]; }
  if (state.startPlayerId === id) state.startPlayerId = null;
  if (state.startRoll) {
    delete state.startRoll.rolls[id];
    for (const k of ['among', 'open']) state.startRoll[k] = state.startRoll[k].filter((x) => x !== id);
  }
  for (const kind of MARKERS) if (state.markers[kind] === id) setMarker(kind, null);
  recent.forget(id);
  waiting.prune(); // gone when all its players are gone
  pruneAttacks();
  syncSeats();
  settleStartRoll();
  const t = state.turn;
  const k = t.order.indexOf(id);
  if (k < 0) return;
  if (t.status === 'running') {
    const wasActive = k === t.active;
    t.order.splice(k, 1);
    if (!t.order.length) state.turn = freshTurn();
    else if (wasActive) { t.active = k - 1; stepTurn(1); } // on to the next one who is still in
    else if (k < t.active) t.active -= 1;
  } else if (t.status === 'confirm') {
    t.status = 'seating';
  }
}

module.exports = {
  startWith,
  pairTeams,
  returnMarkers,
  addLife: settled(addLife), setLife: settled(setLife), liftLife, syncSharedLife, resetScores, changeCmd: settled(changeCmd), setPartner,
  initTurns, beginConfirm, restartClock, setCombat, startTurns, stepTurn, confirmFrom, seatingChanged, autofillSeats, resumeTurn, setClockLimit, clockGoOn,
  attack, attackLocked, attacksOn, answerAttack: settled(answerAttack), askCancelAttack, keepAttack, withdrawAttack, pruneAttacks,
  drain: settled(drain), concede, setOut, resetOut,
  changeCount: settled(changeCount), changeValue, changeTax, addCounter, changeCounter, removeCounter, revert,
  partOff, setBlessing, setShared, drawStartPlayer, beginStartRoll, startRoll, roll, rerollStart, startGame, toLobby, keepWin, removePlayer, MARKERS, setMarker, clearMarkers,
};
