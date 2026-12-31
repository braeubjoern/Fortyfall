// The game state: fresh sessions, players, seats and the checks of a loaded state. No files here:
// the host (server/state.js) reads and saves them and sets host.version first.
// store.state is the current session; it is replaced (not only changed) by a new session, so other
// modules always read it through store.
'use strict';

const random = require('./random');
const VL = require('../../public/rules.js');
const I18N = require('../../public/i18n.js');
const THEMES = require('../../public/themes.js');
const host = require('./host');
const { formatById, normalizeRules, sameRules } = require('./gamemodes');
const { MAX_NAME, TABLE_SHAPES, AVATAR_IDS } = require('./limits');

// Number of the saved game's structure. Raise it when an older saved game would no longer work: a field of the
// game or of a player is added, removed or changes its meaning (a test compares the fields). Settings do not
// count, completeState() fills them in.
const SCHEMA = 9;

// How long a shown card or word stays on the dashboard (seconds, 0 = until hidden).
// These two card settings are no rules of a mode: they never make a mode "changed".
const CARD_SHOW_SECS = [30, 60, 120, 300, 0];

function freshState() {
  return {
    schema: SCHEMA,
    version: host.version, // server version that wrote this state, for the log
    phase: 'lobby', // 'lobby' | 'running'
    // turnTimer: null = no turn tracking, 0 = turns without time limit, otherwise seconds per turn
    settings: { format: 'commander', startingLife: 40, sharedLife: false, cmdAffectsLife: true, startMode: 'roll', animations: true, turnTimer: null, combatPause: true, language: 'en', theme: THEMES.ids[0], playerThemes: true, updateCheck: true, quickplay: true, nextGame: true, lifeLayout: 'sign', cardShowSec: 120, cardCommonWords: false,
      // Rules of the mode (see core/gamemodes.js): goal = score that wins (null = none), steps = amounts of the life
      // buttons, cmdLethal = commander damage that loses, parts = what is on in a game, ownModes = the modes the game master saved.
      goal: null, steps: [1, 5], cmdLethal: 21, parts: Object.fromEntries(VL.PARTS.map((x) => [x, !VL.PARTS_OFF.includes(x)])),
      opts: Object.fromEntries(Object.entries(VL.OPTIONS).map(([k, o]) => [k, o.def])), ownModes: [] }, // opts: see VL.OPTIONS
    players: [], // see newPlayer
    waiting: [], // who joined during a running game: players of the next one (seatWaiting)
    goal: null, // of the running game: a new goal in the settings counts from the next one (VL.goalOf)
    startPlayerId: null,
    // Everybody rolls for the start (settings.startMode 'roll'), else null: rolls = { [player id]: { result, at } },
    // among = ids that can still win, open = those of them who have to roll, tie = they roll again because of a tie,
    // since = when this round of rolls began, doneAt = when the starting player was found, or null.
    startRoll: null,
    round: 0, // increments on every start, lets displays play the draw animation once
    // One seat per player; x/y = position (0..1) around the table, pid = player sitting there.
    table: { shape: 'square', seats: [] },
    // Who holds the Monarch and Initiative markers (player id or null), at most one holder each.
    markers: { monarch: null, initiative: null },
    // Counted for the whole table: day or night (null = neither yet), spells this turn.
    shared: { dayNight: null, storm: 0 },
    // The time limit of the running game (VL.OPTIONS.matchTime): endsAt = when it is over, extra = turns since then.
    clock: { endsAt: null, extra: null },
    // Games won in this match (VL.OPTIONS.bestOf), by side.
    match: { wins: {} },
    // The last score changes, newest last (see recent.js).
    recent: [],
    // The latest dice or coin roll { id, kind, result, by, at } or null (see game.roll).
    roll: null,
    // The planar deck of Planechase with its open card, or null (see planar.js).
    planar: null,
    // Open direct attacks { id, from, to, dmg, cmd, slot, at } waiting for the defender's block (see game.attack).
    attacks: [],
    // The course of the running game for the recap after it, null in the lobby (see recap.js).
    history: null,
    // The countdown to the next game after a won one { by: player id, at: when it starts } or null (see next.js).
    next: null,
    turn: freshTurn(),
  };
}

// A player who just joined. partner = plays two commanders. cmd = commander damage received,
// { [opponent id]: [from their first commander, from their second] } (the second only counts while
// that opponent has partner = true); an opponent without damage has no entry. cmdFree = the part of the
// damage in cmd that took no life (life stopped at its minimum), same shape, no entry when there is none. tax = commander tax
// per own commander. counters = own counters { id, name, value }. token logs the device in and is
// never sent to the pages (view.publicPlayer), and neither are
// device, the random id of the device the player uses, profile, and cmdFree.
// theme: the look the player chose, null = the one of the game (settings.theme).
function newPlayer({ name, color, avatar, theme = null, life }) {
  return {
    id: random.uuid().slice(0, 8),
    token: random.uuid(),
    device: null,
    profile: null, // the id of the profile (see archive.js), null = a guest
    name,
    color,
    avatar,
    theme,
    team: null, // 1..MAX_TEAMS or null
    partner: false,
    life,
    cmd: {},
    cmdFree: {},
    poison: 0,
    tax: [0, 0],
    counters: [],
    conceded: false, // gave up: out of the game, whatever the life total
    blessing: false, // has the City's blessing (any number of players can)
    energy: 0,
    experience: 0,
    out: false, // confirmed to be out (only with VL.OPTIONS.confirmOut)
  };
}

// status: 'off' | 'seating' (game master arranges the table) | 'confirm' (players confirm the order one by one)
//         | 'running' (turns are being played)
function freshTurn() {
  return { status: 'off', order: [], confirmed: 0, active: 0, startedAt: 0, combatAt: 0, number: 0, issue: null };
}

const store = {
  state: null,
  // A session saved before the restart that still has players waits here until the game master
  // chooses in the console whether to continue it or to start a new one: { state, savedAt }.
  pendingRestore: null,
};

// Completes a state read from the file: missing settings get their defaults, unknown values fall
// back to working ones. The game data is used only if it has the same structure (sameSchema), so it
// needs no upgrading; only the settings carry over to another one.
function completeState(s) {
  const base = freshState();
  const settings = { ...base.settings, ...(s.settings || {}) };
  // Up to 0.5.0 the attack button had a setting of its own.
  if (settings.directAttack !== undefined) settings.parts = { ...settings.parts, attack: !!settings.directAttack };
  delete settings.directAttack;
  normalizeRules(settings);
  // Unknown values (e.g. a format that no longer exists) fall back to working ones.
  // A mode whose rules have changed since: the settings stay, as a custom format.
  const mode = formatById(settings.format, settings.ownModes);
  if (!mode || (mode.life != null && !sameRules(settings, mode))) settings.format = 'custom';
  if (!I18N.ids.includes(settings.language)) settings.language = base.settings.language;
  if (!THEMES.ids.includes(settings.theme)) settings.theme = base.settings.theme;
  settings.sharedLife = !!settings.sharedLife;
  // Up to 0.5.1 there was only the automatic draw, on or off.
  if (settings.autoStart === false) settings.startMode = 'manual';
  delete settings.autoStart;
  if (!VL.START_MODES.includes(settings.startMode)) settings.startMode = base.settings.startMode;
  settings.combatPause = settings.combatPause !== false;
  settings.playerThemes = settings.playerThemes !== false;
  settings.updateCheck = settings.updateCheck !== false;
  settings.quickplay = settings.quickplay !== false;
  settings.nextGame = settings.nextGame !== false;
  if (!['sign', 'value'].includes(settings.lifeLayout)) settings.lifeLayout = 'sign';
  if (!CARD_SHOW_SECS.includes(settings.cardShowSec)) settings.cardShowSec = 120;
  settings.cardCommonWords = !!settings.cardCommonWords;
  delete settings.seatsPerDevice; // old setting: players now add seats on their phone themselves
  const st = { ...base, ...s, settings };
  st.next = null; // a countdown does not go on after a restart
  // The planar deck of an older save is not there; a broken one does not fit either.
  if (!st.planar || typeof st.planar !== 'object' || !st.planar.card || typeof st.planar.card.id !== 'string' || !Array.isArray(st.planar.deck)) st.planar = null;
  st.waiting = Array.isArray(s.waiting) ? s.waiting : [];
  // An avatar that no longer exists becomes a free one of the player's look. The name stays.
  const used = [...st.players, ...st.waiting].map((p) => p.avatar);
  const fixAvatars = (list) => list.map((p) => {
    if (AVATAR_IDS.has(p.avatar)) return p;
    const [avatar] = VL.randomAvatars(1, used, (settings.playerThemes && p.theme) || settings.theme);
    used.push(avatar);
    return { ...p, avatar };
  });
  st.players = fixAvatars(st.players);
  st.waiting = fixAvatars(st.waiting);
  syncSeats(st);
  return st;
}

// Empty session that keeps the game master's settings, round counter and table shape.
function newSession(old) {
  const st = freshState();
  st.settings = old.settings;
  st.round = old.round || 0;
  st.table.shape = old.table.shape;
  // A shown card or word does not carry over to a new session. The cast module of the
  // extras keeps the rest (its timer, see extras/cards/cast.js).
  if ('cast' in host.features) host.features.cast = null;
  return st;
}

// Whether this version can continue a saved game.
const sameSchema = (state) => state.schema === SCHEMA;

// saved = { state, savedAt } as read from the file, or null when there is none.
function initialState(saved) {
  if (!saved) return freshState();
  // Game data with another structure: a new session, settings and table shape are kept.
  if (!sameSchema(saved.state)) return newSession(saved.state);
  if (!saved.state.players.length) return saved.state; // nothing worth asking about, keep the settings
  store.pendingRestore = saved;
  return newSession(saved.state);
}

// Keep exactly one seat per player. When the count changes, the seats are laid out anew
// (custom positions are lost) but everybody keeps their place in the clockwise order.
function syncSeats(st = store.state) {
  if (!st.table || !Array.isArray(st.table.seats)) st.table = { shape: 'square', seats: [] };
  if (!TABLE_SHAPES.includes(st.table.shape)) st.table.shape = 'square';
  const ids = new Set(st.players.map((p) => p.id));
  const seen = new Set();
  for (const seat of st.table.seats) {
    if (!ids.has(seat.pid) || seen.has(seat.pid)) seat.pid = null;
    if (seat.pid) seen.add(seat.pid);
  }
  const n = st.players.length;
  if (st.table.seats.length === n) return;
  const order = VL.seatOrder(st.table).map((x) => x.pid);
  while (order.length > n) {
    const empty = order.lastIndexOf(null);
    order.splice(empty >= 0 ? empty : order.length - 1, 1);
  }
  while (order.length < n) order.push(null);
  st.table.seats = VL.tableLayout(st.table.shape, n).map((pos, i) => ({ ...pos, pid: order[i] }));
}

// ---------- players
function findPlayer(id) {
  return store.state.players.find((p) => p.id === id);
}

// A guest who joined while a game runs (see waiting in freshState).
function findWaiting(id) {
  return store.state.waiting.find((p) => p.id === id);
}

// The guests of the next game take their seats now, at the end of the players.
function seatWaiting(st = store.state) {
  st.players.push(...st.waiting);
  st.waiting = [];
  syncSeats(st);
}

function cleanName(name) {
  if (typeof name !== 'string') return null;
  const n = name.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim();
  if (!n) return null;
  return Array.from(n).slice(0, MAX_NAME).join('');
}

// The players and the guests who wait for the next game: a name, a colour and an avatar are taken by both.
const everyone = () => [...store.state.players, ...store.state.waiting];

// The name, or it with " 2", " 3" … appended when another player has it (case ignored); the base is cut so the length holds.
function uniqueName(name, exceptId) {
  const taken = (n) => everyone().some((p) => p.id !== exceptId && p.name.toLowerCase() === n.toLowerCase());
  let n = name;
  for (let k = 2; taken(n); k++) {
    const suffix = ` ${k}`;
    n = Array.from(name).slice(0, MAX_NAME - suffix.length).join('').trimEnd() + suffix;
  }
  return n;
}

function colorTaken(color, exceptId) {
  return everyone().some((p) => p.color === color && p.id !== exceptId);
}

function avatarTaken(avatar, exceptId) {
  return everyone().some((p) => p.avatar === avatar && p.id !== exceptId);
}

function clampInt(n, min, max) {
  n = Math.round(Number(n));
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

module.exports = {
  store, freshState, freshTurn, newPlayer, newSession, syncSeats, completeState, initialState, sameSchema, SCHEMA, CARD_SHOW_SECS,
  findPlayer, findWaiting, seatWaiting, cleanName, uniqueName, colorTaken, avatarTaken, clampInt,
};
