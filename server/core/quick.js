// Quickplay: a game with random names and avatars at once, all players on the device that asks.
'use strict';

const VL = require('../../public/rules.js');
const random = require('./random');
const { MAX_PLAYERS, MAX_NAME, COLORS } = require('./limits');
const { formatById } = require('./gamemodes');
const { store, newPlayer, syncSeats, uniqueName } = require('./state');
const game = require('./game');

// data: { format, count }. Returns { ok, tokens } with the logins of the players, or { error }. Only into an empty lobby.
function quickGame(data) {
  const { state, pendingRestore } = store;
  if (pendingRestore) return { error: 'err.restorePending' };
  if (state.phase !== 'lobby' || state.players.length) return { error: 'err.quickBusy' };
  const format = formatById(data && data.format);
  if (!format || format.life == null) return { error: 'err.formatUnknown' };
  if (!VL.quickCounts(format, MAX_PLAYERS).includes(data.count)) return { error: 'err.notPossible' };

  const colors = [...COLORS];
  for (let i = 0; i < data.count; i++) {
    const pick = VL.randomPick(state.settings.language, state.players.map((p) => p.name), state.players.map((p) => p.avatar), MAX_NAME, state.settings.theme);
    const [color] = colors.splice(random.int(colors.length), 1);
    state.players.push(newPlayer({ ...pick, name: uniqueName(pick.name), color, life: format.life }));
  }
  syncSeats();
  game.startWith(format);
  return { ok: true, tokens: state.players.map((p) => p.token) };
}

module.exports = { quickGame };
