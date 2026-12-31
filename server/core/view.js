// What the pages see, without the server's settings: gameView() is the part of publicState() that
// needs nothing from the environment, the PIN, mDNS, the update check or the network. broadcast.js adds
// the server's own fields.
'use strict';

const host = require('./host');
const { MAX_PLAYERS, MAX_TEAMS, MAX_NAME } = require('./limits');
const THEMES = require('../../public/themes.js');
const { store } = require('./state');
const game = require('./game');
const planar = require('./planar');
const recap = require('./recap');
const next = require('./next');
const archive = require('./archive');
const waiting = require('./waiting');
const { allFormats } = require('./gamemodes');
const { connectedCount } = require('./clients');

// A player as the pages see it: every field except the login token, plus whether a device is connected.
function publicPlayer(p) {
  const out = { ...p, connected: connectedCount(p.id) > 0 };
  delete out.token;
  delete out.device;
  delete out.profile;
  delete out.cmdFree;
  if (!store.state.settings.playerThemes) out.theme = null; // the choice comes back when it is switched on again
  return out;
}

// A mode for the pages: only what they show in a list. Its other rules (life buttons, parts) reach them in
// the settings once it is chosen. The state goes to every connection after each change, so it stays small.
function shortFormat({ id, name, life, shared, goal, own, game }) {
  return { id, name, life, shared, ...(goal != null && { goal }), ...(own && { own }), ...(game && { game }) };
}

// Counts the states sent, always upwards, also over a restart. A page with several connections (the table) gets
// each state on all of them and draws it once.
let seq = Date.now();

// displays: how many dashboards are connected (counted by the host).
// admin: only the consoles get it: also the waiting action (waiting.js) that the
// players' state does not show.
function gameView(displays, admin = false) {
  waiting.noteDisplays(displays);
  const { state, pendingRestore } = store;
  const view = {
    version: host.version,
    shownVersion: host.shownVersion,
    filesVersion: host.filesVersion,
    features: { ...host.features }, // what the extras offer (see host.js), {} without them
    phase: state.phase,
    settings: { ...state.settings, parts: { ...state.settings.parts, attack: game.attacksOn() } },
    attackLocked: game.attackLocked(),
    goal: state.goal, // of the running game (VL.goalOf)
    startPlayerId: state.startPlayerId,
    startRoll: state.startRoll,
    round: state.round,
    maxPlayers: MAX_PLAYERS,
    maxTeams: MAX_TEAMS,
    maxName: MAX_NAME,
    palette: THEMES.palette(state.settings.theme), // the player colours of the chosen look
    formats: allFormats().map(shortFormat),
    table: state.table,
    turn: state.turn,
    markers: state.markers,
    shared: state.shared,
    clock: state.clock,
    match: state.match,
    recent: state.recent,
    roll: state.roll,
    planar: planar.view(),
    attacks: state.attacks,
    next: state.next,
    recap: recap.summary(), // null until the game is won
    stats: recap.stats(), // facts about the running game, null in the lobby
    seq: ++seq,
    serverNow: Date.now(),
    displays,
    restore: pendingRestore && {
      phase: pendingRestore.state.phase,
      players: pendingRestore.state.players.map((p) => p.name),
      savedAt: pendingRestore.savedAt,
    },
    players: state.players.map(publicPlayer),
    waiting: state.waiting.map(publicPlayer),
  };
  if (admin) view.waitingAction = waiting.current();
  return view;
}

// Before each state goes out: score changes can eliminate a player or end the game, so their open
// attacks go before anyone sees them.
function settle() {
  next.prune();
  game.resetOut();
  game.pruneAttacks();
  waiting.check();
  recap.track();
  archive.track();
}

module.exports = { gameView, settle };
