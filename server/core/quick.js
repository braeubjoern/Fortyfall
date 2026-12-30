// Quickplay: a game with random names and avatars at once, all players on the device that asks.
'use strict';

const VL = require('../../public/rules.js');
const random = require('./random');
const { MAX_PLAYERS, MAX_NAME, COLORS } = require('./limits');
const { formatById } = require('./gamemodes');
const { store, newPlayer, syncSeats, uniqueName } = require('./state');
const game = require('./game');

// data: { format, count }. Returns { ok, tokens } with the logins of the players, or { error }. Only into an empty lobby.
// Format 'current': the rules as they are set in the console, kept as they are.
function quickGame(data) {
  const { state, pendingRestore } = store;
  if (pendingRestore) return { error: 'err.restorePending' };
  if (state.phase !== 'lobby' || state.players.length) return { error: 'err.quickBusy' };
  const current = !!data && data.format === 'current';
  const format = current ? null : formatById(data && data.format);
  if (!current && (!format || format.life == null)) return { error: 'err.formatUnknown' };
  const { settings } = state;
  const counts = current ? { id: settings.format, shared: !!settings.sharedLife } : format;
  if (!VL.quickCounts(counts, MAX_PLAYERS).includes(data.count)) return { error: 'err.notPossible' };

  const colors = [...COLORS];
  const life = current ? settings.startingLife : format.life;
  for (let i = 0; i < data.count; i++) {
    const pick = VL.randomPick(state.settings.language, state.players.map((p) => p.name), state.players.map((p) => p.avatar), MAX_NAME, state.settings.theme);
    const [color] = colors.splice(random.int(colors.length), 1);
    state.players.push(newPlayer({ ...pick, name: uniqueName(pick.name), color, life }));
  }
  syncSeats();
  if (!current) {
    game.startWith(format);
  } else {
    if (settings.startMode === 'manual') settings.startMode = 'roll'; // nobody is there to draw
    game.pairTeams();
    const err = game.startGame();
    if (err) {
      state.players = [];
      syncSeats();
      return { error: err };
    }
  }
  return { ok: true, tokens: state.players.map((p) => p.token) };
}

module.exports = { quickGame };
