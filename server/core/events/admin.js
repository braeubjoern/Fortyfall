// Console events: the session (restore, start, reset), players, the marker and settings of the game.
// The PIN, the log and the host's own settings stay in server/sockets/admin.js.
'use strict';

const VL = require('../../../public/rules.js');
const I18N = require('../../../public/i18n.js');
const THEMES = require('../../../public/themes.js');
const { MAX_TEAMS, COLOR_IDS, AVATAR_IDS } = require('../limits');
const { formatById, allFormats, checkRules, sameRules, applyFormat, rulesOf, MAX_OWN } = require('../gamemodes');
const { store, freshTurn, newSession, findPlayer, cleanName, avatarTaken, colorTaken, clampInt } = require('../state');
const game = require('../game');
const recap = require('../recap');
const { sockets, claims } = require('../clients');
const hostInfo = require('../host');

module.exports = ({ io, adminOn, removePlayer, logEvent, hostSettings }) => {
  // ---------- session
  // After a restart: continue the saved session or start a new one (keeping the settings).
  adminOn('admin:restore', ({ restore }) => {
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

  adminOn('admin:start', () => game.startGame());

  adminOn('admin:rerollStart', () => {
    const state = store.state;
    if (state.phase !== 'running' || !state.players.length) return 'err.notRunning';
    state.startPlayerId = game.drawStartPlayer();
    state.round += 1;
    game.initTurns();
  });

  adminOn('admin:restart', () => game.startGame()); // new round, same players

  adminOn('admin:toLobby', () => {
    const state = store.state;
    game.keepWin(); // the game that is over counts for its match, while it is still running
    state.phase = 'lobby';
    state.startPlayerId = null;
    state.turn = freshTurn();
    state.clock = { endsAt: null, extra: null };
    game.resetScores();
    game.clearMarkers();
  });

  // id null = nobody holds the marker
  adminOn('admin:marker', ({ kind, id }) => {
    if (!game.MARKERS.includes(kind)) return 'err.notPossible';
    if (id !== null && !findPlayer(id)) return 'err.playerNotFound';
    const off = game.partOff(kind);
    if (off) return off;
    game.setMarker(kind, id);
  });

  adminOn('admin:roll', ({ kind }) => {
    const rolled = game.roll(kind, 'gm');
    if (!rolled || typeof rolled === 'string') return rolled || 'err.notPossible';
  });

  adminOn('admin:resetAll', () => {
    logEvent('new session started (reset)');
    store.state = newSession(store.state);
    sockets.clear();
    claims.clear();
    io.emit('kicked');
  });

  // ---------- players
  adminOn('admin:kick', ({ id }) => {
    if (!findPlayer(id)) return 'err.playerNotFound';
    removePlayer(id);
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
      p.name = n;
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
    const { format, startingLife, sharedLife, cmdAffectsLife, autoStart, animations, turnTimer, language, theme, playerThemes, goal, steps, parts, opts, cmdLethal, combatPause } = data;
    const state = store.state;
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
    if ((format !== undefined || goal !== undefined) && VL.modeLocked(state)) return 'err.modeLocked';
    const newLife = startingLife === undefined ? null : clampInt(startingLife, 0, VL.LIFE_MAX);
    if (startingLife !== undefined && newLife === null) return 'err.lifeInvalid';
    // Rules: checked together with the life total (a life below 1 needs a goal), in the shape of a mode file.
    const cur = state.settings;
    const oldMatchTime = VL.optOf(state, 'matchTime'); // before a mode in this message changes it
    const curParts = newFormat && newFormat.life != null ? newFormat.parts : cur.parts; // a mode in the same message brings its own
    const curOpts = newFormat && newFormat.life != null ? newFormat.opts : cur.opts;
    const rules = checkRules({
      life: newLife === null ? cur.startingLife : newLife,
      goal: goal === undefined ? cur.goal : goal === '' ? null : goal,
      steps: steps === undefined ? cur.steps : steps,
      cmdLethal: cmdLethal === undefined ? cur.cmdLethal : cmdLethal,
      parts: parts === undefined ? curParts : { ...curParts, ...(parts && typeof parts === 'object' ? parts : { x: 0 }) },
      opts: opts === undefined ? curOpts : { ...curOpts, ...(opts && typeof opts === 'object' ? opts : { x: 0 }) },
    });
    if (rules.error) return rules.key;
    if (parts !== undefined && parts.attack && game.attackLocked()) return 'err.attackLocked';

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
    if (autoStart !== undefined) state.settings.autoStart = !!autoStart;
    if (animations !== undefined) state.settings.animations = !!animations;
    if (playerThemes !== undefined) state.settings.playerThemes = !!playerThemes;
    game.pruneAttacks(); // mode off, or a shared-life change that makes opponents team mates
  });
};
