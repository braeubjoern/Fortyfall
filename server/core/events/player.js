// Player events: sign in (token, claim code or join), edit, leave, life and commander damage, turns.
'use strict';

const random = require('../random');
const { MAX_PLAYERS, COLOR_IDS, AVATAR_IDS } = require('../limits');
const { formatById } = require('../gamemodes');
const VL = require('../../../public/rules.js');
const THEMES = require('../../../public/themes.js');
const { store, findPlayer, findWaiting, cleanName, uniqueName, colorTaken, avatarTaken, syncSeats, newPlayer } = require('../state');
const game = require('../game');
const planar = require('../planar');
const waiting = require('../waiting');
const next = require('../next');
const recent = require('../recent');
const archive = require('../archive');
const { PROFILE, sockets, redeemClaim } = require('../clients');

const ROLL_GAP_MS = 2000;
// The random id a device sends when it signs a player in, or null.
const deviceOf = (data) => (data && typeof data.device === 'string' && /^[\w-]{8,40}$/.test(data.device) ? data.device : null);
// The look a player chose. The look of the game is no choice of its own: it changes with the setting.
const themeOf = (id) => (id === store.state.settings.theme ? null : id);
const themeKnown = (id) => id === undefined || id === null || THEMES.ids.includes(id);
const lastRoll = new Map(); // player id -> time of the last roll (memory only)
// Claim codes are short enough to type: wrong ones are counted, and after CLAIM_FAILS in a minute
// that device cannot try again until the minute is over. (A code works once and for 10 minutes.)
const CLAIM_FAILS = 60; // of 31^8 codes: far too few to guess one, enough that typing errors lock nobody out
const claimFails = new Map(); // address of the device (socket.data.address, if the host knows it) -> times of its wrong codes

module.exports = ({ io, socket, on, ack, currentPlayer, removePlayer, broadcast }) => {
  on('display:hello', () => {
    socket.data.isDisplay = true;
    broadcast();
  });

  // The page tells whether it is really seen (visible and not inert below the console):
  // a connected page that is not shown counts as away for a waiting action (waiting.js).
  on('player:shown', (data, cb) => {
    if (data && typeof data.shown === 'boolean') {
      socket.data.shown = data.shown;
      waiting.check();
    }
    ack(cb, { ok: true });
  });

  on('player:hello', (data, cb) => {
    const token = data && data.token;
    // Until the game master decides, the phone keeps its login and waits.
    if (store.pendingRestore) return ack(cb, { ok: false, pending: true });
    const p = token && store.state.players.find((x) => x.token === token);
    if (p) {
      p.device = deviceOf(data);
      sockets.set(socket.id, p.id);
      ack(cb, { ok: true, id: p.id });
      broadcast();
      return;
    }
    // A guest of the next game: the same, but the ack says that it waits.
    const w = token && store.state.waiting.find((x) => x.token === token);
    if (w) {
      w.device = deviceOf(data);
      sockets.set(socket.id, w.id);
      ack(cb, { ok: true, id: w.id, waiting: true });
      broadcast();
    } else {
      ack(cb, { ok: false });
    }
  });

  on('player:claim', (data, cb) => {
    const now = Date.now();
    for (const [address, times] of claimFails) if (now - times.at(-1) > 60000) claimFails.delete(address);
    const from = socket.data.address || '';
    const fails = (claimFails.get(from) || []).filter((at) => now - at <= 60000);
    if (fails.length >= CLAIM_FAILS) return ack(cb, { error: 'err.tooFast' });
    const code = data && typeof data.code === 'string' ? data.code : '';
    const id = redeemClaim(code);
    // A code for a profile: this device keeps its new key, joining comes later — unless the profile already
    // has a seat or a place in the waiting list, which the code then takes over exactly as a seat code does
    // (below), and the answer carries the seat's token and the profile's new key together.
    const known = id && id.startsWith(PROFILE) && archive.find(id.slice(PROFILE.length));
    const mine = known && [...store.state.players, ...store.state.waiting].find((x) => x.profile === known.id);
    if (known && !mine) {
      ack(cb, { ok: true, key: archive.rekey(known) });
      io.emit('claimed', { id: known.id });
      return;
    }
    const p = mine || (id && findPlayer(id));
    if (!p) {
      claimFails.set(from, [...fails, now]);
      return ack(cb, { error: 'err.claimInvalid' });
    }
    // New token: the old device can no longer reconnect as this player.
    p.token = random.uuid();
    p.device = deviceOf(data);
    for (const [sid, pid] of sockets) {
      if (pid === p.id && sid !== socket.id) {
        sockets.delete(sid);
        io.to(sid).emit('replaced');
      }
    }
    sockets.set(socket.id, p.id);
    const key = known ? archive.rekey(known) : null;
    ack(cb, { ok: true, id: p.id, token: p.token, ...(key && { key }), ...(store.state.waiting.includes(p) && { waiting: true }) });
    io.emit('claimed', { id: p.id });
    if (known) io.emit('claimed', { id: known.id }); // the console's profile dialog closes on it, too
    broadcast();
  });

  on('player:join', (data, cb) => {
    const state = store.state;
    if (store.pendingRestore) return ack(cb, { error: 'err.restorePending' });
    // A game may run: a guest who joins then waits for the next one.
    if (state.players.length + state.waiting.length >= MAX_PLAYERS) return ack(cb, { error: 'err.maxPlayers', params: { n: MAX_PLAYERS } });
    const name = cleanName(data && data.name);
    if (!name) return ack(cb, { error: 'err.name' });
    const color = data && data.color;
    if (!COLOR_IDS.has(color)) return ack(cb, { error: 'err.color' });
    if (colorTaken(color)) return ack(cb, { error: 'err.colorTaken' });
    const avatar = data && data.avatar;
    if (!AVATAR_IDS.has(avatar)) return ack(cb, { error: 'err.avatar' });
    if (avatarTaken(avatar)) return ack(cb, { error: 'err.avatarTaken' });
    if (!themeKnown(data.theme)) return ack(cb, { error: 'err.themeUnknown' });
    const known = data.remember ? archive.byKey(data.key) : null;
    if (known && archive.playing(known.id)) return ack(cb, { error: 'err.profileBusy' });
    const p = newPlayer({ name: uniqueName(name, null), color, avatar, theme: themeOf(data.theme || null), life: state.settings.startingLife });
    p.device = deviceOf(data);
    const waiting = state.phase !== 'lobby';
    if (waiting) state.waiting.push(p); // no seat and no place in the turn order yet
    else {
      state.players.push(p);
      syncSeats();
    }
    sockets.set(socket.id, p.id);
    const profile = data.remember ? archive.remember(p, data.key, name) : null;
    ack(cb, { ok: true, id: p.id, token: p.token, ...(waiting && { waiting: true }), ...(profile && { key: profile.key }) });
    broadcast();
  });

  on('player:update', (data, cb) => {
    const p = currentPlayer();
    if (!p) return ack(cb, { error: 'err.notJoined' });
    if (data && data.avatar !== undefined) {
      if (!AVATAR_IDS.has(data.avatar)) return ack(cb, { error: 'err.avatarInvalid' });
      if (avatarTaken(data.avatar, p.id)) return ack(cb, { error: 'err.avatarTaken' });
    }
    if (data && !themeKnown(data.theme)) return ack(cb, { error: 'err.themeUnknown' });
    let name;
    if (data && data.name !== undefined) {
      name = cleanName(data.name);
      if (!name) return ack(cb, { error: 'err.name' });
    }
    if (data && data.color !== undefined) {
      if (!COLOR_IDS.has(data.color)) return ack(cb, { error: 'err.colorInvalid' });
      if (colorTaken(data.color, p.id)) return ack(cb, { error: 'err.colorTaken' });
      p.color = data.color;
    }
    if (name !== undefined) p.name = uniqueName(name, p.id); // after all checks: a refused update changes nothing
    if (data && data.theme !== undefined) p.theme = themeOf(data.theme);
    if (data && data.avatar !== undefined) p.avatar = data.avatar;
    archive.update(p, name);
    ack(cb, { ok: true });
    broadcast();
  });

  on('player:leave', (_d, cb) => {
    const p = currentPlayer() || findWaiting(sockets.get(socket.id));
    if (!p) return ack(cb, { ok: true });
    if (store.pendingRestore) return ack(cb, { error: 'err.restorePending' });
    removePlayer(p.id);
    if (store.state.phase === 'running' && !store.state.players.length) game.toLobby();
    ack(cb, { ok: true });
    broadcast();
  });

  on('player:life', (data, cb) => {
    const p = currentPlayer();
    const delta = Number(data && data.delta);
    if (!p || store.state.phase !== 'running' || VL.gaveUp(p, store.state) || !VL.stepsOf(store.state.settings).some((n) => n === Math.abs(delta) && Number.isInteger(delta))) return ack(cb, { error: 'err.notPossible' });
    game.addLife(p, delta, p.id);
    ack(cb, { ok: true });
    broadcast();
  });

  on('player:cmd', (data, cb) => {
    const p = currentPlayer();
    const delta = Number(data && data.delta);
    if (!p || store.state.phase !== 'running' || ![-1, 1].includes(delta)) return ack(cb, { error: 'err.notPossible' });
    if (game.partOff('cmd')) return ack(cb, { error: 'err.partOff' });
    game.changeCmd(p, data.fromId, delta, Number(data.slot) === 2 ? 2 : 1, p.id);
    ack(cb, { ok: true });
    broadcast();
  });

  // Poison, energy, experience and the player's own counters (±1), commander tax (± its step): only while the game runs.
  const running = (p) => p && store.state.phase === 'running';
  for (const kind of ['poison', 'tax', 'ctr', 'energy', 'experience']) {
    const { event, part } = VL.COUNTS[kind];
    on(`player:${event}`, (data, cb) => {
      const p = currentPlayer();
      const delta = Number(data && data.delta);
      if (!running(p) || Math.abs(delta) !== VL.stepOf(store.state, kind)) return ack(cb, { error: 'err.notPossible' });
      if (game.partOff(part)) return ack(cb, { error: 'err.partOff' });
      game.changeCount(p, kind, delta, { slot: Number(data.slot) === 2 ? 2 : 1, ctrId: data.id }, p.id);
      ack(cb, { ok: true });
      broadcast();
    });
  }

  // Each opponent loses n life; gain: 'none', 'once' (n) or 'sum' (what they lost together).
  on('player:drain', (data, cb) => {
    const p = currentPlayer();
    const err = p ? game.drain(p, data && data.n, data && data.gain) : 'err.notPossible';
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  // on = give up, off = take it back.
  on('player:concede', (data, cb) => {
    const p = currentPlayer();
    const err = p ? game.concede(p, !!(data && data.on)) : 'err.notPossible';
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  // on = confirm out (confirmOut option), off = take it back.
  on('player:out', (data, cb) => {
    const p = currentPlayer();
    const err = p ? game.setOut(p, !!(data && data.on)) : 'err.notPossible';
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  // Direct attack: send damage (part of it commander damage) to an opponent; the opponent answers with a block.
  on('player:attack', (data, cb) => {
    const p = currentPlayer();
    const d = data || {};
    const err = p ? game.attack(p.id, d.to, d.dmg, d.cmd === undefined ? 0 : d.cmd, d.slot === undefined ? 1 : d.slot) : 'err.notPossible';
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  on('player:attackWithdraw', (data, cb) => {
    const p = currentPlayer();
    const at = p && store.state.attacks.find((x) => x.id === (data && data.id));
    if (!at || at.from !== p.id) return ack(cb, { error: 'err.notPossible' });
    game.withdrawAttack(at.id);
    ack(cb, { ok: true });
    broadcast();
  });

  // The defender asks to cancel; the attacker accepts with player:attackWithdraw or declines here.
  on('player:attackCancel', (data, cb) => {
    const p = currentPlayer();
    const err = p ? game.askCancelAttack(data && data.id, p.id) : 'err.notPossible';
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  on('player:attackKeep', (data, cb) => {
    const p = currentPlayer();
    const err = p ? game.keepAttack(data && data.id, p.id) : 'err.notPossible';
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  on('player:block', (data, cb) => {
    const p = currentPlayer();
    const d = data || {};
    const at = p && store.state.attacks.find((x) => x.id === d.id);
    const err = at && at.to === p.id ? game.answerAttack(at.id, d.block, d.blockCmd, p.id) : 'err.notPossible';
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  // Reverts the player's own latest score change (recent.js: only within 10 s).
  on('player:undo', (_d, cb) => {
    const p = currentPlayer();
    if (!running(p) || !recent.undo(p.id)) return ack(cb, { error: 'err.nothingToUndo' });
    ack(cb, { ok: true });
    broadcast();
  });

  // The table view starts its own game with the defaults of a mode, without the game master: only while everybody who
  // joined sits on that device, which it shows with their logins. Format 'current': the rules set in the console.
  on('player:startTable', (data, cb) => {
    const { state } = store;
    const d = data || {};
    if (store.pendingRestore) return ack(cb, { error: 'err.restorePending' });
    if (!state.settings.quickplay) return ack(cb, { error: 'err.quickOff' });
    if (state.phase !== 'lobby') return ack(cb, { error: 'err.running' });
    const tokens = new Set(Array.isArray(d.tokens) ? d.tokens : []);
    if (!currentPlayer() || !state.players.every((p) => tokens.has(p.token))) return ack(cb, { error: 'err.tableOthers' });
    if (d.format === 'current') { // the rules as they are set in the console
      if (state.settings.startMode === 'manual') return ack(cb, { error: 'err.notPossible' });
      game.pairTeams();
      const err = game.startGame();
      if (err) return ack(cb, { error: err });
    } else {
      const format = formatById(d.format);
      if (!format || format.life == null) return ack(cb, { error: 'err.formatUnknown' });
      if (!VL.quickCounts(format, MAX_PLAYERS).includes(state.players.length)) return ack(cb, { error: 'err.notPossible' });
      game.startWith(format);
    }
    ack(cb, { ok: true });
    broadcast();
  });

  // The time-up question (VL.clockAsk) from a device that all players sit on, or the phone that hosts: goOn true goes on,
  // false ends the game as a draw (the seats stay).
  on('player:clock', (data, cb) => {
    const { state } = store;
    const d = data || {};
    if (store.pendingRestore) return ack(cb, { error: 'err.restorePending' });
    const tokens = new Set(Array.isArray(d.tokens) ? d.tokens : []);
    const all = !!currentPlayer() && state.players.every((p) => tokens.has(p.token));
    if (!all && socket.local !== true) return ack(cb, { error: 'err.tableOthers' });
    if (!VL.clockAsk(state, Date.now())) return ack(cb, { error: 'err.notPossible' });
    if (d.goOn) game.clockGoOn();
    else game.toLobby();
    ack(cb, { ok: true });
    broadcast();
  });

  // After a won game: the next one, or with quit the end (lobby, everybody signed out). For the phone that hosts, and for
  // a device that all players sit on, which it shows with their logins. With stop: a running game ends for good, the
  // seats stay in the lobby (only for a device that all players sit on). Quit also signs everybody out in the lobby
  // (the table's wait panel after such a stop); a running game without a winner refuses it.
  on('player:again', (data, cb) => {
    const { state } = store;
    const d = data || {};
    if (store.pendingRestore) return ack(cb, { error: 'err.restorePending' });
    const tokens = new Set(Array.isArray(d.tokens) ? d.tokens : []);
    const all = !!currentPlayer() && state.players.every((p) => tokens.has(p.token));
    if (d.stop) {
      if (state.phase !== 'running') return ack(cb, { error: 'err.notPossible' });
      if (!all) return ack(cb, { error: 'err.tableOthers' });
      game.toLobby();
      ack(cb, { ok: true });
      broadcast();
      return;
    }
    if (d.quit) {
      if (!VL.winner(state) && state.phase !== 'lobby') return ack(cb, { error: 'err.notPossible' });
      if (!all) return ack(cb, { error: 'err.tableOthers' });
      // The players before toLobby(): it seats the guests who waited, and those stay.
      const before = [...state.players];
      game.toLobby();
      for (const p of before) removePlayer(p.id);
      ack(cb, { ok: true });
      broadcast();
      return;
    }
    if (!VL.winner(state)) return ack(cb, { error: 'err.notPossible' });
    // On a server socket.local is something else (Socket.IO), but never true.
    if (!all && socket.local !== true) return ack(cb, { error: 'err.tableOthers' });
    const err = game.startGame();
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  // After a won game: on = start the countdown to the next one, off = stop it. Everybody who joined can do both.
  on('player:next', (data, cb) => {
    const p = currentPlayer();
    if (store.pendingRestore) return ack(cb, { error: 'err.restorePending' });
    if (!p) return ack(cb, { error: 'err.notJoined' });
    let err = null;
    if (data && data.on) err = next.begin(p, broadcast);
    else next.stop();
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  // Dice and coin: works in the lobby and in the game, one roll per player per 2 s. table: the dice in the middle of
  // the table view, which belong to nobody.
  on('player:roll', (data, cb) => {
    const p = currentPlayer();
    if (!p) return ack(cb, { error: 'err.notJoined' });
    const now = game.roll.now();
    if (now - (lastRoll.get(p.id) || -Infinity) < ROLL_GAP_MS) return ack(cb, { error: 'err.tooFast' });
    const rolled = game.roll(data && data.kind, data && data.table === true ? 'table' : p.id);
    if (!rolled || typeof rolled === 'string') return ack(cb, { error: rolled || 'err.notPossible' });
    lastRoll.set(p.id, now);
    ack(cb, { ok: true });
    broadcast();
  });

  // Planechase: roll the planar die, travel on, or trigger the chaos of the open plane.
  for (const [event, act] of [['player:planarRoll', planar.roll], ['player:planeswalk', planar.planeswalk], ['player:planarChaos', planar.chaos]]) {
    on(event, (_d, cb) => {
      const p = currentPlayer();
      const err = act(p ? p.id : null);
      if (err) return ack(cb, { error: err });
      ack(cb, { ok: true });
      broadcast();
    });
  }

  // The player's d20 for the start of the game.
  on('player:startRoll', (data, cb) => {
    const p = currentPlayer();
    if (!p) return ack(cb, { error: 'err.notJoined' });
    const err = game.startRoll(p.id);
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  // Monarch and Initiative: on = take it (from whoever has it), off = give it back (only if held).
  on('player:marker', (data, cb) => {
    const p = currentPlayer();
    const kind = data && data.kind;
    if (!running(p) || !game.MARKERS.includes(kind)) return ack(cb, { error: 'err.notPossible' });
    if (game.partOff(kind)) return ack(cb, { error: 'err.partOff' });
    if (data.on && VL.isDead(p, store.state)) return ack(cb, { error: 'err.notPossible' });
    if (data.on) game.setMarker(kind, p.id);
    else if (store.state.markers[kind] === p.id) game.setMarker(kind, null);
    ack(cb, { ok: true });
    broadcast();
  });

  // City's blessing: on = has it, off = gives it up. Any number of players can have it.
  on('player:blessing', (data, cb) => {
    const p = currentPlayer();
    if (!running(p)) return ack(cb, { error: 'err.notPossible' });
    const err = game.setBlessing(p, data && data.on);
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  // Day and night, storm: they belong to the whole table.
  on('player:shared', (data, cb) => {
    const p = currentPlayer();
    const err = running(p) ? game.setShared(data && data.kind, data && data.value) : 'err.notPossible';
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  // Adding and removing own counters works in the lobby too.
  on('player:counterAdd', (data, cb) => {
    const p = currentPlayer();
    if (!p) return ack(cb, { error: 'err.notJoined' });
    if (game.partOff('counters')) return ack(cb, { error: 'err.partOff' });
    const err = game.addCounter(p, data && data.name);
    if (err) return ack(cb, { error: err });
    ack(cb, { ok: true });
    broadcast();
  });

  on('player:counterRemove', (data, cb) => {
    const p = currentPlayer();
    if (!p) return ack(cb, { error: 'err.notJoined' });
    game.removeCounter(p, data && data.id);
    ack(cb, { ok: true });
    broadcast();
  });

  on('player:partner', (data, cb) => {
    const p = currentPlayer();
    if (!p) return ack(cb, { error: 'err.notJoined' });
    if (game.partOff('cmd')) return ack(cb, { error: 'err.partOff' });
    game.setPartner(p, data && data.on);
    ack(cb, { ok: true });
    broadcast();
  });

  on('player:confirmOrder', (data, cb) => {
    const p = currentPlayer();
    const t = store.state.turn;
    if (!p || t.status !== 'confirm' || t.order[t.confirmed] !== p.id) return ack(cb, { error: 'err.notPossible' });
    if (data && data.ok) {
      t.confirmed += 1;
      if (t.confirmed >= t.order.length) game.startTurns();
    } else {
      const prev = t.confirmed > 0 ? findPlayer(t.order[t.confirmed - 1]) : null;
      t.status = 'seating';
      t.issue = { by: p.name, after: prev ? prev.name : null };
    }
    ack(cb, { ok: true });
    broadcast();
  });

  // Only the player whose turn it is.
  const onTurn = (p) => {
    const t = store.state.turn;
    return p && t.status === 'running' && t.order[t.active] === p.id;
  };

  // Combat phase (active player, only with the turn timer): pauses the timer until it ends.
  on('player:combat', (data, cb) => {
    if (!onTurn(currentPlayer())) return ack(cb, { error: 'err.notYourTurn' });
    if (!VL.canPause(store.state)) return ack(cb, { error: 'err.noTimer' });
    game.setCombat(!!(data && data.on));
    ack(cb, { ok: true });
    broadcast();
  });

  on('player:endTurn', (_d, cb) => {
    if (!onTurn(currentPlayer())) return ack(cb, { error: 'err.notYourTurn' });
    game.stepTurn(1);
    ack(cb, { ok: true });
    broadcast();
  });
};
