// Console events: the session (restore, start, reset), players, the marker and settings of the game.
// The PIN, the log and the host's own settings stay in server/sockets/admin.js.
'use strict';

const VL = require('../../../public/rules.js');
const I18N = require('../../../public/i18n.js');
const THEMES = require('../../../public/themes.js');
const { MAX_TEAMS, COLOR_IDS, AVATAR_IDS } = require('../limits');
const { formatById, allFormats, checkRules, sameRules, applyFormat, rulesOf, MAX_OWN } = require('../gamemodes');
const { store, newSession, findPlayer, findWaiting, cleanName, uniqueName, avatarTaken, colorTaken, clampInt, CARD_SHOW_SECS } = require('../state');
const game = require('../game');
const planar = require('../planar');
const waiting = require('../waiting');
const recap = require('../recap');
const { sockets, claims } = require('../clients');
const hostInfo = require('../host');

module.exports = ({ io, adminOn, removePlayer, logEvent, hostSettings, broadcast }) => {
  // ---------- session
  // After a restart: continue the saved session or start a new one (keeping the settings).
  adminOn('admin:restore', ({ restore }) => {
    waiting.drop();
    const saved = store.pendingRestore;
    if (!saved) return 'err.nothingToRestore';
    store.state = restore ? saved.state : newSession(saved.state);
    store.pendingRestore = null;
    if (restore) {
      store.state.version = hostInfo.version;
      recap.resume(saved.savedAt);
      game.resumeTurn(saved.savedAt);
    }
    logEvent(restore ? 'session restored' : 'new session started');
    sockets.clear();
    claims.clear();
    // Phones log in again: into their old seat, or onto the join screen of the new session.
    setTimeout(() => io.emit('resession'), 0);
  });

  // Dice, drawing the starting player and a new game may wait for the return to the
  // table (waiting.js). Only one waits at a time: without replace it is refused.
  adminOn('admin:start', (data) => {
    const gate = waiting.gate(data);
    if (gate) return gate;
    if (waiting.start({ kind: 'start' }, data, broadcast, io)) return null;
    return game.startGame();
  });

  // While the players roll, this ends it with a draw. Otherwise it starts over, with a roll if that is the setting.
  adminOn('admin:rerollStart', (data) => {
    const gate = waiting.gate(data);
    if (gate) return gate;
    if (waiting.start({ kind: 'rerollStart' }, data, broadcast, io)) return null;
    return game.rerollStart();
  });

  adminOn('admin:restart', (data) => { // new round, same players
    const gate = waiting.gate(data);
    if (gate) return gate;
    if (waiting.start({ kind: 'restart' }, data, broadcast, io)) return null;
    return game.startGame();
  });

  adminOn('admin:cancelWaiting', () => waiting.drop());

  adminOn('admin:toLobby', () => game.toLobby());

  // The time-up question (VL.clockAsk): the game goes on. The other answer is admin:toLobby, a draw.
  adminOn('admin:clockGoOn', () => game.clockGoOn());

  // id null = nobody holds the marker
  adminOn('admin:marker', ({ kind, id }) => {
    if (!game.MARKERS.includes(kind)) return 'err.notPossible';
    if (id !== null && !findPlayer(id)) return 'err.playerNotFound';
    const off = game.partOff(kind);
    if (off) return off;
    game.setMarker(kind, id);
  });

  adminOn('admin:roll', (data) => {
    const gate = waiting.gate(data);
    if (gate) return gate;
    if (waiting.start({ kind: 'roll', dice: data.kind }, data, broadcast, io)) return null;
    const rolled = game.roll(data.kind, 'gm');
    if (!rolled || typeof rolled === 'string') return rolled || 'err.notPossible';
  });

  // Planechase for the game master: roll the planar die, travel on, or trigger the chaos.
  adminOn('admin:planarRoll', () => planar.roll('gm'));
  adminOn('admin:planeswalk', () => planar.planeswalk('gm'));
  adminOn('admin:planarChaos', () => planar.chaos('gm'));

  adminOn('admin:resetAll', () => {
    waiting.drop();
    logEvent('new session started (reset)');
    store.state = newSession(store.state);
    sockets.clear();
    claims.clear();
    io.emit('kicked');
  });

  // ---------- players
  adminOn('admin:kick', ({ id }) => {
    if (!findPlayer(id) && !findWaiting(id)) return 'err.playerNotFound';
    removePlayer(id);
    if (store.state.phase === 'running' && !store.state.players.length) game.toLobby();
  });

  adminOn('admin:edit', ({ id, name, color, avatar }) => {
    const p = findPlayer(id);
    if (!p) return 'err.playerNotFound';
    if (avatar !== undefined) {
      if (!AVATAR_IDS.has(avatar)) return 'err.avatarInvalid';
      if (avatarTaken(avatar, id)) return 'err.avatarTaken';
      p.avatar = avatar;
    }
    if (name !== undefined) {
      const n = cleanName(name);
      if (!n) return 'err.nameInvalid';
      p.name = uniqueName(n, id);
    }
    if (color !== undefined) {
      if (!COLOR_IDS.has(color)) return 'err.colorInvalid';
      if (colorTaken(color, id)) return 'err.colorTaken';
      p.color = color;
    }
  });

  adminOn('admin:team', ({ id, team }) => {
    const p = findPlayer(id);
    if (!p) return 'err.playerNotFound';
    const before = p.team;
    if (team === null || team === '' || team === 0 || team === '0') p.team = null;
    else {
      const t = clampInt(team, 1, MAX_TEAMS);
      if (t === null) return 'err.teamInvalid';
      p.team = t;
    }
    // The sides changed, so the games won so far no longer belong to them.
    if (p.team !== before) store.state.match.wins = {};
    if (store.state.phase === 'running') game.syncSharedLife();
    game.pruneAttacks();
  });

  adminOn('admin:life', ({ id, delta, value }) => {
    const p = findPlayer(id);
    if (!p) return 'err.playerNotFound';
    if (value !== undefined) {
      const v = clampInt(value, VL.LIFE_MIN, VL.LIFE_MAX);
      if (v === null) return 'err.valueInvalid';
      game.setLife(p, v, 'gm');
    } else {
      const d = clampInt(delta, -100, 100);
      if (d === null) return 'err.valueInvalid';
      game.addLife(p, d, 'gm');
    }
  });

  adminOn('admin:cmd', ({ id, fromId, delta, slot }) => {
    const p = findPlayer(id);
    const d = clampInt(delta, -100, 100);
    if (!p || d === null) return 'err.invalid';
    if (game.partOff('cmd')) return 'err.partOff';
    game.changeCmd(p, fromId, d, Number(slot) === 2 ? 2 : 1, 'gm');
  });

  for (const kind of ['poison', 'tax', 'ctr', 'energy', 'experience']) {
    const { event, part } = VL.COUNTS[kind];
    adminOn(`admin:${event}`, ({ id, slot, counterId, delta }) => {
      const p = findPlayer(id);
      const d = clampInt(delta, -100, 100);
      if (!p || d === null) return 'err.invalid';
      if (game.partOff(part)) return 'err.partOff';
      game.changeCount(p, kind, d, { slot: Number(slot) === 2 ? 2 : 1, ctrId: counterId }, 'gm');
    });
  }

  // The game master answers for an absent phone (no block) or withdraws an open attack.
  adminOn('admin:attackConfirm', ({ id }) => game.answerAttack(id, 0, 0, 'gm'));

  adminOn('admin:attackWithdraw', ({ id }) => {
    if (!store.state.attacks.some((x) => x.id === id)) return 'err.notPossible';
    game.withdrawAttack(id);
  });

  adminOn('admin:concede', ({ id, on: out }) => {
    const p = findPlayer(id);
    return p ? game.concede(p, !!out) : 'err.playerNotFound';
  });

  adminOn('admin:out', ({ id, on }) => {
    const p = findPlayer(id);
    return p ? game.setOut(p, !!on) : 'err.playerNotFound';
  });

  adminOn('admin:partner', ({ id, on: two }) => {
    const p = findPlayer(id);
    if (!p) return 'err.playerNotFound';
    if (game.partOff('cmd')) return 'err.partOff';
    game.setPartner(p, two);
  });

  adminOn('admin:blessing', ({ id, on: has }) => {
    const p = findPlayer(id);
    return p ? game.setBlessing(p, has) : 'err.playerNotFound';
  });

  adminOn('admin:shared', ({ kind, value }) => game.setShared(kind, value));

  // ---------- own modes: the current rules saved under a name
  const ownModes = () => store.state.settings.ownModes;
  const ownById = (id) => ownModes().find((m) => m.id === id);

  adminOn('admin:modeSave', ({ name }) => {
    const n = typeof name === 'string' ? name.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim() : '';
    if (!n || Array.from(n).length > 80 || allFormats().some((f) => f.name.toLowerCase() === n.toLowerCase())) return 'err.modeName';
    if (ownModes().length >= MAX_OWN) return 'err.modeMax';
    const next = Math.max(0, ...ownModes().map((m) => Number(m.id.slice(4)))) + 1;
    const mode = { id: `own-${next}`, name: n, ...structuredClone(rulesOf(store.state.settings)), own: true };
    ownModes().push(mode);
    store.state.settings.format = mode.id;
  });

  adminOn('admin:modeUpdate', ({ id }) => {
    const m = ownById(id);
    if (!m) return 'err.formatUnknown';
    Object.assign(m, structuredClone(rulesOf(store.state.settings)));
    store.state.settings.format = m.id;
  });

  adminOn('admin:modeDelete', ({ id }) => {
    if (!ownById(id)) return 'err.formatUnknown';
    store.state.settings.ownModes = ownModes().filter((m) => m.id !== id);
    if (store.state.settings.format === id) store.state.settings.format = 'custom';
  });

  // ---------- settings
  adminOn('admin:settings', (data) => {
    const { format, startingLife, sharedLife, cmdAffectsLife, startMode, animations, turnTimer, language, theme, playerThemes, goal, steps, parts, opts, cmdLethal, combatPause, nextGame, lifeLayout, cardShowSec, cardCommonWords } = data;
    const state = store.state;
    const planarBefore = VL.partOn(state, 'planechase');
    const bestOfBefore = VL.optOf(state, 'bestOf');
    // The host's part (name, address, update check) is checked first; a refused message changes nothing.
    const host = hostSettings(data);
    if (host.error) return host.error;
    // Check the game settings too before anything is changed.
    if (language !== undefined && !I18N.ids.includes(language)) return 'err.languageUnknown';
    if (theme !== undefined && !THEMES.ids.includes(theme)) return 'err.themeUnknown';
    const timerOff = turnTimer === null || turnTimer === '';
    const newTimer = turnTimer === undefined || timerOff ? null : clampInt(turnTimer, 0, 3600);
    if (turnTimer !== undefined && !timerOff && newTimer === null) return 'err.timerInvalid';
    const newFormat = format === undefined ? null : formatById(format);
    if (format !== undefined && !newFormat) return 'err.formatUnknown';
    if (startMode !== undefined && !VL.START_MODES.includes(startMode)) return 'err.notPossible';
    if (lifeLayout !== undefined && !['sign', 'value'].includes(lifeLayout)) return 'err.notPossible';
    if (cardShowSec !== undefined && !CARD_SHOW_SECS.includes(cardShowSec)) return 'err.notPossible';
    if ((format !== undefined || goal !== undefined) && VL.modeLocked(state)) return 'err.modeLocked';
    const newLife = startingLife === undefined ? null : clampInt(startingLife, 0, VL.LIFE_MAX);
    if (startingLife !== undefined && newLife === null) return 'err.lifeInvalid';
    // Rules: checked together with the life total (a life below 1 needs a goal), in the shape of a mode file.
    const cur = state.settings;
    // In a running game with a goal, points cannot become life or back.
    if (newLife !== null && VL.modeLocked(state) && VL.goalOf(state) && (newLife === 0) !== (cur.startingLife === 0)) return 'err.modeLocked';
    const oldMatchTime = VL.optOf(state, 'matchTime'); // before a mode in this message changes it
    // A preset in the same message brings its own rules into the check (as parts and opts already did), unless
    // the message sets a value itself; 'custom' (life null) keeps the current values. Only the check sees the
    // preset here — applying it below is unchanged.
    const preset = newFormat && newFormat.life != null ? newFormat : null;
    const curParts = preset ? preset.parts : cur.parts;
    const curOpts = preset ? preset.opts : cur.opts;
    const rules = checkRules({
      life: newLife === null ? (preset ? preset.life : cur.startingLife) : newLife,
      goal: goal === undefined ? (preset ? preset.goal ?? null : cur.goal) : goal === '' ? null : goal,
      steps: steps === undefined ? (preset ? preset.steps : cur.steps) : steps,
      cmdLethal: cmdLethal === undefined ? (preset ? preset.cmdLethal : cur.cmdLethal) : cmdLethal,
      parts: parts === undefined ? curParts : { ...curParts, ...(parts && typeof parts === 'object' ? parts : { x: 0 }) },
      opts: opts === undefined ? curOpts : { ...curOpts, ...(opts && typeof opts === 'object' ? opts : { x: 0 }) },
    });
    if (rules.error) return rules.key;
    if (parts !== undefined && parts.attack && game.attackLocked()) return 'err.attackLocked';
    // Lowering the rules in a running game must not put every player out at once: then nobody would win.
    if (state.phase === 'running' && (goal !== undefined || steps !== undefined || cmdLethal !== undefined || parts !== undefined || opts !== undefined)) {
      const r = rules.rules;
      const after = { ...state, settings: { ...cur, goal: r.goal, steps: r.steps, cmdLethal: r.cmdLethal, parts: r.parts, opts: r.opts } };
      const alive = state.players.filter((p) => !VL.isDead(p, state));
      if (alive.length && alive.every((p) => VL.isDead(p, after))) return 'err.nobodyLeft';
    }

    host.apply();
    if (language !== undefined) state.settings.language = language;
    if (theme !== undefined) state.settings.theme = theme;
    if (turnTimer !== undefined) {
      const wasOn = VL.turnsOn(state);
      state.settings.turnTimer = newTimer;
      if (wasOn !== VL.turnsOn(state)) game.initTurns();
      if (!(newTimer > 0)) game.setCombat(false); // no timer, nothing to pause
    }
    if (format !== undefined) {
      applyFormat(state.settings, newFormat); // a preset decides all its rules; custom keeps them
      if (newFormat.life != null && state.phase === 'lobby') game.resetScores();
    }
    if (startingLife !== undefined) {
      state.settings.startingLife = newLife;
      if (state.phase === 'lobby') game.resetScores();
    }
    if (sharedLife !== undefined) state.settings.sharedLife = !!sharedLife;
    if (goal !== undefined) state.settings.goal = rules.rules.goal;
    if (steps !== undefined) state.settings.steps = rules.rules.steps;
    if (cmdLethal !== undefined) state.settings.cmdLethal = rules.rules.cmdLethal;
    if (parts !== undefined) state.settings.parts = rules.rules.parts;
    if (opts !== undefined) state.settings.opts = rules.rules.opts;
    // belowZero switched off in a running game: whoever is below 0 goes up to 0 (no change is recorded).
    if (opts !== undefined && state.phase === 'running') game.liftLife();
    // A running game keeps its start: a new time limit counts from there.
    if (state.phase === 'running' && VL.optOf(state, 'matchTime') !== oldMatchTime) game.setClockLimit();
    // Another number of games: the wins counted so far do not fit it.
    if (VL.optOf(state, 'bestOf') !== bestOfBefore) state.match.wins = {};
    // Changing a rule by hand: a mode that no longer fits becomes a custom setting.
    const cf = formatById(state.settings.format);
    if (!cf || (cf.life != null && !sameRules(state.settings, cf))) state.settings.format = 'custom';
    if (state.phase === 'running' && (sharedLife !== undefined || format !== undefined)) game.syncSharedLife();
    if (cmdAffectsLife !== undefined) state.settings.cmdAffectsLife = !!cmdAffectsLife;
    if (combatPause !== undefined) {
      state.settings.combatPause = !!combatPause;
      if (!combatPause) game.setCombat(false);
    }
    if (startMode !== undefined) state.settings.startMode = startMode;
    if (lifeLayout !== undefined) state.settings.lifeLayout = lifeLayout; // a look setting, not a rule of a mode
    if (cardShowSec !== undefined) state.settings.cardShowSec = cardShowSec; // how long a shown card stays, not a rule of a mode
    if (cardCommonWords !== undefined) state.settings.cardCommonWords = !!cardCommonWords; // whether common words show, not a rule of a mode
    if (animations !== undefined) state.settings.animations = !!animations;
    if (playerThemes !== undefined) state.settings.playerThemes = !!playerThemes;
    if (nextGame !== undefined) state.settings.nextGame = !!nextGame;
    game.pruneAttacks(); // mode off, or a shared-life change that makes opponents team mates
    waiting.prune(); // dice switched off: a waiting roll is dropped
    // Planechase switched on in a running game makes its deck; switched off clears it.
    if (VL.partOn(state, 'planechase') !== planarBefore) {
      if (VL.partOn(state, 'planechase')) planar.start();
      else planar.clear();
    }
  });
};
