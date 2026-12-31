// The rules of a game as plain functions of the state: no page, no texts. The game core, the server and the pages
// share them; the pages reach them through VL (public/common.js).
// Default player names come from the avatars: each creature + thing combination is a name and an avatar at once.
const RULES_AVATARS = typeof VLAvatars !== 'undefined' ? VLAvatars : require('./avatars.js');

const Rules = {
  CMD_OUT: 21, // commander damage from one commander, unless the mode has its own limit
  LIFE_MAX: 9999, // no life total goes higher, also the most for a goal
  LIFE_MIN: -999,
  STEP_MAX: 99, // of a life button
  // Two-Headed Giant team (shared life): the team mates of p, p included; otherwise null.
  teamOf(p, state) {
    return state && state.settings && state.settings.sharedLife && p.team ? state.players.filter((q) => q.team === p.team) : null;
  },
  // Poison counted against p: the team's total in Two-Headed Giant, else p's own.
  poisonOf(p, state) {
    const team = Rules.teamOf(p, state);
    return team ? team.reduce((s, q) => s + (q.poison || 0), 0) : p.poison || 0;
  },
  cmdMax: (state) => (state && state.settings && state.settings.cmdLethal) || Rules.CMD_OUT,
  cmdLethal: (state, v) => v >= Rules.cmdMax(state),
  // The poison limit that counts for p: the team's in Two-Headed Giant, else p's own (settings.opts).
  poisonMax(p, state) {
    return Rules.optOf(state, Rules.teamOf(p, state) ? 'poisonTeam' : 'poisonOut');
  },
  poisonLethal(p, state) {
    return Rules.partOn(state, 'poison') && Rules.poisonOf(p, state) >= Rules.poisonMax(p, state);
  },
  // Would lose by the counts (life, commander damage, poison), before anybody confirms it.
  wouldLose(p, state) {
    // With a goal nobody is out at 0 life; a part that is off does not count.
    const goal = Rules.goalOf(state);
    const out = (q) => (!goal && q.life <= 0)
      || (Rules.partOn(state, 'cmd') && Rules.cmdValues(q).some((v) => Rules.cmdLethal(state, v)));
    // Two-Headed Giant: when one player loses (e.g. 21 commander damage), the whole team loses;
    // poison counts for the team (15).
    const team = Rules.teamOf(p, state);
    if (team) return team.some(out) || Rules.poisonLethal(p, state);
    return out(p) || Rules.poisonLethal(p, state);
  },
  // Gave up, own or (Two-Headed Giant) a team mate's; only with the concede part on.
  gaveUp(p, state) {
    return Rules.partOn(state, 'concede') && (Rules.teamOf(p, state) || [p]).some((q) => !!q.conceded);
  },
  // Out: gave up at once. Otherwise would lose, and with the confirmOut option only once confirmed (a team mate's in Two-Headed Giant).
  isDead(p, state) {
    if (Rules.gaveUp(p, state)) return true;
    if (!Rules.wouldLose(p, state)) return false;
    if (!Rules.optOf(state, 'confirmOut')) return true;
    return (Rules.teamOf(p, state) || [p]).some((q) => !!q.out);
  },
  // The player would be out but has not confirmed it yet (confirmOut option): the pages ask them.
  outOpen(p, state) {
    return state.phase === 'running' && Rules.optOf(state, 'confirmOut') && Rules.wouldLose(p, state)
      && !Rules.isDead(p, state) && !Rules.winner(state);
  },
  // What the concede button offers p: 'on' (give up), 'off' (take it back) or null (out or game over).
  concedeState(p, state) {
    if (state.phase !== 'running' || !Rules.partOn(state, 'concede')) return null;
    if (p.conceded) return 'off';
    return Rules.isDead(p, state) || Rules.winner(state) ? null : 'on';
  },
  // The question before giving up: with shared life a whole team goes out together, else only p.
  concedeQuestion(p, state) {
    const team = Rules.teamOf(p, state);
    return team && team.length > 1 ? 'concede.qTeam' : 'concede.q';
  },
  // Whether p can use "each opponent loses life": still in, and the game is not decided.
  canDrain(p, state) {
    return state.phase === 'running' && Rules.partOn(state, 'drain') && !p.conceded && !Rules.isDead(p, state) && !Rules.winner(state);
  },
  // The opponents "each opponent loses life" hits: everybody still in who is not in p's team.
  opponentsOf(state, p) {
    return state.players.filter((o) => o.id !== p.id && !(p.team && o.team === p.team) && !Rules.isDead(o, state));
  },
  // The player may undo this change: their own change to their own values, or their "each opponent loses".
  canUndo(e, pid) {
    return e.by === pid && (e.pid === pid || !!e.drain);
  },
  // True when the game master changed a player this entry hit after it in the list (time order, also within
  // the same millisecond): the whole group counts, with shared life a team mate counts too. Such a change
  // can no longer be undone, and no older one is offered instead.
  undoBlocked(list, i, state) {
    const e = list[i];
    if (!e) return false;
    const group = e.group ? list.filter((x) => x.group === e.group) : [e];
    const hit = new Set(group.map((x) => x.pid));
    if (state && state.settings && state.settings.sharedLife) {
      for (const id of [...hit]) {
        const p = (state.players || []).find((q) => q.id === id);
        if (p && p.team) for (const q of state.players) if (q.team === p.team) hit.add(q.id);
      }
    }
    const first = e.group ? list.indexOf(group[0]) : i;
    return list.slice(first + 1).some((x) => x.by === 'gm' && hit.has(x.pid));
  },
  // The player's newest n changes to their own scores, newest first: [{ e, life }], life = their life total right
  // after the change. It counts back from the current total; null when the change does not touch life, and for
  // all of them with shared life.
  lastChanges(state, pid, n = 5) {
    const p = state.players.find((x) => x.id === pid);
    if (!p) return [];
    const shared = !!state.settings.sharedLife;
    const mine = (state.recent || []).filter((e) => e.pid === pid);
    const out = [];
    let life = p.life;
    for (let i = mine.length - 1; i >= 0 && out.length < n; i--) {
      const e = mine[i];
      const lifeChange = e.kind === 'life' ? e.delta : e.kind === 'cmd' && e.life ? -(e.lost ?? e.delta) : null; // cmd: damage taken as life
      out.push({ e, life: shared || lifeChange === null ? null : life });
      if (lifeChange !== null && !shared) life -= lifeChange; // the total before this change
    }
    return out;
  },
  // Commander damage that p received from the opponent's commander n (1 or 2).
  // p.cmd = { [fromId]: [first commander, second commander] }.
  cmdValue(p, fromId, n = 1) {
    return (p.cmd[fromId] || [])[n - 1] || 0;
  },
  // All commander damage values p received, from every commander of every opponent.
  cmdValues(p) {
    return Object.values(p.cmd).flat();
  },
  // ---------- rules of a game mode (state.settings.goal, steps, parts; all optional: older states have none)
  PARTS: ['cmd', 'tax', 'poison', 'monarch', 'initiative', 'blessing', 'counters', 'attack', 'drain', 'dice', 'concede', 'energy', 'experience', 'dayNight', 'storm', 'planechase'],
  PARTS_OFF: ['energy', 'experience', 'dayNight', 'storm', 'planechase'], // off unless a mode or the game master switches them on
  DEFAULT_STEPS: [1, 5],
  // What is counted beside life, one entry each: the part of the game it belongs to, the step of its buttons and the
  // highest value. The events (player:<event>, admin:<event>), undo, the console and the pages read this table.
  COUNTS: {
    cmd: { part: 'cmd', event: 'cmd', step: 1, max: 999 },
    poison: { part: 'poison', event: 'poison', step: 1, max: 99 },
    tax: { part: 'tax', event: 'tax', max: 99 }, // its step is the taxStep option
    ctr: { part: 'counters', event: 'counter', step: 1, max: 999 },
    energy: { part: 'energy', event: 'energy', step: 1, max: 999 },
    experience: { part: 'experience', event: 'experience', step: 1, max: 999 },
  },
  // The step of the buttons of a kind: the taxStep option for the tax, else COUNTS (the game master can change it).
  stepOf(state, kind) {
    return kind === 'tax' ? Rules.optOf(state, 'taxStep') : Rules.COUNTS[kind].step;
  },
  // Markers, in the order they are shown. one: only one player holds it (state.markers[kind] = id), else every
  // player can have it (player[kind] = true). Each is a part of the game with the same name.
  MARKERS: { monarch: { one: true }, initiative: { one: true }, blessing: { one: false } },
  holds(state, p, kind) {
    return Rules.MARKERS[kind].one ? (state.markers || {})[kind] === p.id : !!p[kind];
  },
  // The markers of this game, and those that p holds.
  markersOn(state) {
    return Object.keys(Rules.MARKERS).filter((k) => Rules.partOn(state, k));
  },
  marksOf(state, p) {
    return Rules.markersOn(state).filter((k) => Rules.holds(state, p, k));
  },
  // The counters of p in this game, one row each: poison, commander tax (one per own commander, slot 1 and 2),
  // energy, experience and the own ones. key tells the rows of a kind apart, name only the own ones have.
  counterRows(state, p) {
    const row = (kind, key, value, more = {}) => ({ kind, key, value, step: Rules.stepOf(state, kind), ...more });
    const on = (kind) => Rules.partOn(state, Rules.COUNTS[kind].part);
    const tax = p.tax || [0, 0];
    const slots = p.partner && Rules.partOn(state, 'cmd') ? [1, 2] : [1];
    return [
      ...(on('poison') ? [row('poison', '', p.poison || 0, { lethal: Rules.poisonLethal(p, state) })] : []),
      ...(on('tax') ? slots.map((n) => row('tax', n, tax[n - 1], { of: slots.length })) : []),
      ...(on('energy') ? [row('energy', '', p.energy || 0)] : []),
      ...(on('experience') ? [row('experience', '', p.experience || 0)] : []),
      ...(on('ctr') ? (p.counters || []).map((c) => row('ctr', c.id, c.value, { name: c.name })) : []),
    ];
  },
  // The roll buttons stay off this long after a roll (0 with animations off); the pages animate for ROLL_SPIN_MS of it.
  ROLL_LOCK_MS: 3000,
  // True while the last roll still runs (server time now): the roll buttons are off then.
  // The pages unlock a little after the server (clock offset, network), so a tap right then is not refused.
  ROLL_UNLOCK_SLACK_MS: 300,
  // A clock that was set back does not lock them for longer than a roll takes.
  rollLocked(state, now) {
    const left = state && state.roll && state.roll.until > 0 ? state.roll.until + Rules.ROLL_UNLOCK_SLACK_MS - now : 0;
    return left > 0 && left <= 2 * Rules.ROLL_LOCK_MS;
  },
  partOn(state, part) {
    const parts = state && state.settings && state.settings.parts;
    const on = parts && parts[part];
    return typeof on === 'boolean' ? on : !Rules.PARTS_OFF.includes(part);
  },
  // Further rules of a mode (settings.opts): a number from min to max, one of a list, or yes/no. def = as before.
  OPTIONS: {
    poisonOut: { min: 1, max: 99, def: 10 }, // poison counters that put a player out
    poisonTeam: { min: 1, max: 99, def: 15 }, // the same for a team with shared life
    taxStep: { min: 1, max: 20, def: 2 }, // commander tax per cast
    belowZero: { def: true }, // life can go below 0
    confirmOut: { def: false }, // out only after the player has confirmed it
    matchTime: { min: 0, max: 600, def: 0 }, // minutes for the whole game, 0 = no limit
    bestOf: { list: [1, 3, 5], def: 1 }, // games of a match
  },
  optOf(state, key) {
    const opts = state && state.settings && state.settings.opts;
    return opts && opts[key] !== undefined ? opts[key] : Rules.OPTIONS[key].def;
  },
  optValid(key, v) {
    const o = Object.hasOwn(Rules.OPTIONS, key) && Rules.OPTIONS[key];
    if (!o) return false;
    if (typeof o.def === 'boolean') return typeof v === 'boolean';
    return Number.isInteger(v) && (o.list ? o.list.includes(v) : v >= o.min && v <= o.max);
  },
  // The time limit of the game at now, or null when there is none (not running, no limit, or a winner).
  // phase: 'run' (time left), 'last' (time up, turns go on), 'extra' (extra turn 1..5), 'over' (all five ended),
  // 'noTurns' (time up, but no turn is running).
  clockState(state, now) {
    const c = state && state.clock;
    if (!c || c.endsAt == null || state.phase !== 'running' || Rules.winner(state)) return null;
    const left = c.endsAt - now;
    if (left > 0) return { left, extra: c.extra, phase: 'run' };
    if (c.extra === 6) return { left, extra: 6, phase: 'over' };
    if (typeof c.extra === 'number') return { left, extra: c.extra, phase: 'extra' };
    return { left, extra: null, phase: state.turn.status === 'running' ? 'last' : 'noTurns' };
  },
  // Time is up with no winner and the extra turns over, or time is up without turns tracked at all: the question
  // whether the game goes on. Asked once per game: clock.goOn is set when it goes on.
  clockAsk(state, now) {
    const c = Rules.clockState(state, now);
    if (!c || state.clock.goOn) return false;
    return c.phase === 'over' || (c.phase === 'noTurns' && !Rules.turnsOn(state));
  },
  // Whether the turn timer can be stopped for the combat phase.
  canPause: (state) => state.settings.turnTimer > 0 && state.settings.combatPause !== false,
  // How the starting player is found: everybody rolls a d20, drawn at random at once, or drawn by the game master later.
  START_MODES: ['roll', 'auto', 'manual'],
  // While a game runs, until somebody has won, the mode and the goal stay as they are.
  modeLocked(state) { return state.phase === 'running' && !Rules.winner(state); },
  // The score to reach, or null. A running game keeps the goal it started with (state.goal): its scores fit no other.
  goalOf(state) {
    const kept = state && state.phase === 'running' && state.goal !== undefined;
    const g = kept ? state.goal : state && state.settings && state.settings.goal;
    return Number.isInteger(g) && g > 0 ? g : null;
  },
  // A game with a goal that starts at 0 counts points, not life: the pages and the recap say so.
  countsPoints: (state) => !!Rules.goalOf(state) && state.settings.startingLife === 0,
  // The lowest life total: 0 with a goal (nobody is out at 0) or with belowZero off, else LIFE_MIN.
  lifeMin: (state) => (Rules.goalOf(state) || Rules.optOf(state, 'belowZero') === false ? 0 : Rules.LIFE_MIN),
  // The amounts of the life buttons, ascending, each once. Both off means 1.
  stepsOf(settings) {
    const raw = settings && Array.isArray(settings.steps) ? settings.steps : Rules.DEFAULT_STEPS;
    const list = [...new Set(raw.filter((n) => Number.isInteger(n) && n >= 1 && n <= Rules.STEP_MAX))].sort((a, b) => a - b);
    return list.length ? list : [1];
  },
  teamsUsed(state) {
    return state.players.some((p) => p.team);
  },
  // Opposing sides: one per team (by team number), then every player without a team on their own.
  sides(state) {
    const teams = new Map();
    const solo = [];
    for (const p of state.players) {
      if (!p.team) { solo.push({ team: null, players: [p] }); continue; }
      if (!teams.has(p.team)) teams.set(p.team, { team: p.team, players: [] });
      teams.get(p.team).players.push(p);
    }
    return [...[...teams.values()].sort((a, b) => a.team - b.team), ...solo];
  },
  // The side that is left standing once every other side is out, or null.
  winner(state) {
    if (state.phase !== 'running') return null;
    const sides = Rules.sides(state);
    if (sides.length < 2) return null;
    const alive = sides.filter((s) => s.players.some((p) => !Rules.isDead(p, state)));
    // With a goal the first side (team with shared life) at the goal wins, the highest if several are.
    const goal = Rules.goalOf(state);
    if (goal) {
      const best = (s) => Math.max(...s.players.map((p) => p.life));
      const hit = alive.filter((s) => best(s) >= goal).sort((a, b) => best(b) - best(a))[0];
      if (hit) return hit;
    }
    return alive.length === 1 ? alive[0] : null;
  },
  // Everybody from the winner down, the last one out first: [{ p, won, out, place }]. outs = [{ pid, t }] of the recap.
  // Players who went out together, a shared team and the winning team hold one place.
  places(state, outs) {
    const win = Rules.winner(state);
    const won = (p) => !!win && (win.team ? p.team === win.team : win.players.some((q) => q.id === p.id));
    const at = (x) => (x.out ? x.out.t : Infinity);
    const rows = state.players.map((p) => ({ p, won: won(p), out: outs.find((o) => o.pid === p.id) || null }));
    rows.sort((a, b) => (b.won - a.won) || (at(a) === at(b) ? 0 : at(b) - at(a)));
    let place = 0;
    rows.forEach((x, i) => {
      const prev = rows[i - 1];
      if (!prev || x.won !== prev.won || (!x.won && at(x) !== at(prev))) place += 1;
      x.place = place;
    });
    return rows;
  },
  // Games won in a match (OPTIONS.bestOf > 1). A side is keyed by its team, or by its player when it has none.
  sideKeyOf(side) { return side.team ? 't' + side.team : side.players[0].id; },
  // Stored wins plus the game running now, if this side is winning it: that win is stored only when the next game starts.
  matchWins(state, side) {
    if (Rules.optOf(state, 'bestOf') <= 1) return 0;
    const key = Rules.sideKeyOf(side);
    const stored = state.match && state.match.wins;
    const live = Rules.winner(state);
    return ((stored && stored[key]) || 0) + (live && Rules.sideKeyOf(live) === key ? 1 : 0);
  },
  // The side that has won enough games of the match, or null.
  matchWinner(state) {
    const best = Rules.optOf(state, 'bestOf');
    if (best <= 1) return null;
    return Rules.sides(state).find((s) => Rules.matchWins(state, s) >= (best + 1) / 2) || null;
  },

  // ---------- table & seating
  // Seat positions (0..1 within the table area) for n seats, numbered clockwise from the top left.
  tableLayout(shape, n) {
    const out = [];
    if (shape === 'rect') {
      // Long table: seats along both long sides, top left→right, bottom right→left.
      const top = Math.ceil(n / 2), bottom = n - top;
      for (let i = 0; i < top; i++) out.push({ x: 0.1 + 0.8 * (i + 0.5) / top, y: 0.1 });
      for (let i = 0; i < bottom; i++) out.push({ x: 0.9 - 0.8 * (i + 0.5) / bottom, y: 0.9 });
    } else if (shape === 'square') {
      // Everybody sits at a side, never at a corner: as many at each side as possible, the rest first at the top, then
      // opposite. Three have the bottom side free.
      const rest = n % 4 === 3 && n < 4 ? [0, 1, 3] : [0, 2, 1].slice(0, n % 4);
      for (let side = 0; side < 4; side++) {
        const k = Math.floor(n / 4) + (rest.includes(side) ? 1 : 0);
        for (let i = 0; i < k; i++) {
          const a = 0.12 + 0.76 * ((i + 0.5) / k);
          out.push([{ x: a, y: 0.08 }, { x: 0.92, y: a }, { x: 1 - a, y: 0.92 }, { x: 0.08, y: 1 - a }][side]);
        }
      }
    } else {
      for (let i = 0; i < n; i++) {
        const t = -Math.PI / 2 - Math.PI / n + (i * 2 * Math.PI) / n;
        out.push({ x: 0.5 + 0.42 * Math.cos(t), y: 0.5 + 0.4 * Math.sin(t) });
      }
    }
    return out
      .map((p) => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 }))
      .sort((a, b) => Rules.seatKey(a) - Rules.seatKey(b));
  },
  // Clockwise angle of a seat around the table centre (screen coordinates), counted from the top left.
  seatKey(s) {
    const start = (-160 * Math.PI) / 180;
    return (Math.atan2(s.y - 0.5, s.x - 0.5) - start + 4 * Math.PI) % (2 * Math.PI);
  },
  // Seats in clockwise order around the table, counted from the top left.
  seatOrder(table) {
    return table.seats.map((s, i) => ({ ...s, index: i })).sort((a, b) => Rules.seatKey(a) - Rules.seatKey(b));
  },
  // Whether every player sits on this device (present: each seat's player, or null): only then may it end the round itself.
  allHere(state, present) {
    return !!state && present.length === state.players.length && present.every(Boolean);
  },
  // Where a blood splat (public/fx.js) may land on a dashboard tile: the box of `want` px (the splat's core,
  // drops and drips stay inside it) in a corner of the largest free rectangle of tile (rects as
  // getBoundingClientRect gives them), so it never lies over a blocked rectangle (the life digits, the name).
  // Smaller when the tile is small, null when no place of at least 40 px is free. rand chooses the corner.
  splatSpot(tile, blocked, want, rand = Math.random) {
    const rect = (r) => r && { left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height };
    let free = [rect(tile)];
    for (const b of blocked || []) {
      const box = rect(b);
      if (!box) continue;
      free = free.flatMap((r) => (box.right <= r.left || box.left >= r.right || box.bottom <= r.top || box.top >= r.bottom)
        ? [r]
        : [
          { ...r, bottom: Math.min(r.bottom, box.top) },
          { ...r, top: Math.max(r.top, box.bottom) },
          { left: r.left, right: Math.min(r.right, box.left), top: Math.max(r.top, box.top), bottom: Math.min(r.bottom, box.bottom) },
          { left: Math.max(r.left, box.right), right: r.right, top: Math.max(r.top, box.top), bottom: Math.min(r.bottom, box.bottom) },
        ].filter((x) => x.right > x.left && x.bottom > x.top));
    }
    // 3 px in from every edge, for the blur of the goo filter around the splat.
    free = free.map((r) => ({ left: r.left + 3, top: r.top + 3, right: r.right - 3, bottom: r.bottom - 3 })).filter((r) => r.right > r.left && r.bottom > r.top);
    let best = null;
    for (const r of free) {
      const fit = Math.min(want, r.right - r.left, r.bottom - r.top);
      if (fit >= 40 && (!best || fit > best.fit)) best = { r, fit };
    }
    if (!best) return null;
    const corner = Math.min(3, Math.floor(rand() * 4));
    return {
      left: corner % 2 ? best.r.right - best.fit : best.r.left,
      top: corner < 2 ? best.r.top : best.r.bottom - best.fit,
      size: best.fit,
    };
  },
  seatingComplete(state) {
    return state.table.seats.length > 0 && state.table.seats.every((s) => s.pid);
  },
  // Player ids clockwise around the table, starting with startId.
  orderFrom(state, startId) {
    const ids = Rules.seatOrder(state.table).map((s) => s.pid).filter(Boolean);
    const k = Math.max(0, ids.indexOf(startId));
    return ids.slice(k).concat(ids.slice(0, k));
  },

  // ---------- turns
  turnsOn(state) {
    return state.settings.turnTimer !== null && state.settings.turnTimer !== undefined;
  },
  activePlayer(state) {
    const t = state.turn;
    if (!t || t.status !== 'running') return null;
    return state.players.find((p) => p.id === t.order[t.active]) || null;
  },
  // Player who has to confirm the seating next.
  confirmPlayer(state) {
    const t = state.turn;
    if (!t || t.status !== 'confirm') return null;
    return state.players.find((p) => p.id === t.order[t.confirmed]) || null;
  },
  // Milliseconds left in the current turn (negative = overtime), or null without a time limit.
  turnLeft(state, serverNow) {
    const t = state.turn;
    if (!t || t.status !== 'running' || !(state.settings.turnTimer > 0)) return null;
    // In the combat phase the clock stands at the moment it was paused.
    return t.startedAt + state.settings.turnTimer * 1000 - (t.combatAt || serverNow);
  },
  // Combat phase running: the turn timer is paused.
  inCombat(state) {
    const t = state && state.turn;
    return !!(t && t.status === 'running' && t.combatAt && state.settings.turnTimer > 0);
  },
  // Below 30 % of the starting life a player's avatar looks battered (only while the game runs).
  isHurt(p, state) {
    return state.phase === 'running' && p.life < state.settings.startingLife * 0.3;
  },
  // Hurt, still in the game and no goal: the life counts down (with a goal the points count up).
  lowLife(p, state) {
    return Rules.isHurt(p, state) && p.life > 0 && !Rules.isDead(p, state) && !Rules.goalOf(state);
  },
  // The free avatars offered in a look: those of its set, or all others when none of them is left. Without a look: all.
  freeAvatars(look, ok) {
    const own = RULES_AVATARS.sets[look] || RULES_AVATARS.ids;
    const free = own.filter(ok);
    return free.length ? free : RULES_AVATARS.ids.filter(ok);
  },
  // A random default player and its avatar from the set of a look: a creature with a thing, no human names, so nobody is
  // assigned a gender. English "Pizza Sea Turtle", German "Meeresschildkröte mit Pizza"; the avatar is the
  // same combination. Names in `takenNames` (any case), avatars in `takenAvatars` and names longer
  // than `max` characters are not used.
  randomPick(lang, takenNames = [], takenAvatars = [], max = 28, look = null) {
    const l = lang === 'de' ? 'de' : 'en';
    const names = new Set(takenNames.map((n) => String(n).toLowerCase()));
    const avs = new Set(takenAvatars);
    const free = Rules.freeAvatars(look, (id) => {
      const n = RULES_AVATARS.name(id, l);
      return !avs.has(id) && !names.has(n.toLowerCase()) && Array.from(n).length <= max;
    });
    const id = free.length ? free[Math.floor(Math.random() * free.length)] : RULES_AVATARS.ids[0];
    return { name: RULES_AVATARS.name(id, l), avatar: id };
  },
  // Player numbers Quickplay offers for a mode, up to max. Teams of two need an even number from 4.
  quickCounts(format, max) {
    const [from, to] = { brawl: [2, 2], brawlmulti: [3, 8] }[format.id] || [2, 8]; // these two name their players
    const all = [2, 3, 4, 5, 6, 7, 8].filter((n) => n <= max && n >= from && n <= to);
    return format.shared ? all.filter((n) => n >= 4 && n % 2 === 0) : all;
  },
  randomName(lang, taken = [], max = 28, look = null) {
    return Rules.randomPick(lang, taken, [], max, look).name;
  },
  // `count` random avatar ids from the set of a look that are not in `exclude` (for the choice under the name).
  randomAvatars(count, exclude = [], look = null) {
    const ex = new Set(exclude);
    const pool = Rules.freeAvatars(look, (id) => !ex.has(id));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, count);
  },
  // ---------- direct attack
  // Markup for the attack sheet, the attacker's open attacks and the defender's dialog, shared by the
  // phone and the table view. Buttons carry data-atk* / data-blk* attributes (plus `btn`, extra
  // attributes for the page); the page keeps the form objects and wires the events.
  ATTACK_MAX: 99,
  // Players p may attack: everybody else who is still in, in Two-Headed Giant only players of other teams.
  attackTargets(state, p) {
    const shared = state.settings && state.settings.sharedLife;
    return state.players.filter((o) => o.id !== p.id && !(shared && p.team && o.team === p.team) && !Rules.isDead(o, state));
  },
  // The attack form { to, dmg, cmd, slot, err } brought into range for p: an opponent that can still be
  // attacked (the only one is preselected), damage 1..99, commander part 0..damage, slot 2 only with two
  // commanders and a commander part.
  attackForm(state, p, form = {}) {
    const clamp = (v, lo, hi, d) => (Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : d);
    const targets = Rules.attackTargets(state, p);
    const to = targets.some((o) => o.id === form.to) ? form.to : targets.length === 1 ? targets[0].id : null;
    const dmg = clamp(form.dmg, 1, Rules.ATTACK_MAX, 1);
    const cmd = Rules.partOn(state, 'cmd') ? clamp(form.cmd, 0, dmg, 0) : 0;
    return { to, dmg, cmd, slot: p.partner && cmd > 0 && form.slot === 2 ? 2 : 1, err: form.err || '' };
  },
  // Open attacks on / by a player, oldest first.
  attacksOn(state, pid) {
    return (state.attacks || []).filter((a) => a.to === pid);
  },
  attacksBy(state, pid) {
    return (state.attacks || []).filter((a) => a.from === pid);
  },
  // The block form { block, blockCmd, err } brought into range for an attack.
  blockForm(attack, form = {}) {
    const clamp = (v, hi) => (Number.isInteger(v) ? Math.min(hi, Math.max(0, v)) : 0);
    return { block: clamp(form.block, attack.dmg - attack.cmd), blockCmd: clamp(form.blockCmd, attack.cmd), err: form.err || '' };
  },
  // What confirming a block costs the defender, as the server applies it: { life, cmd }. The commander
  // part takes life too when commander damage subtracts life.
  blockLoss(state, attack, form) {
    const f = Rules.blockForm(attack, form);
    const cmd = attack.cmd - f.blockCmd;
    const counts = Rules.partOn(state, 'cmd'); // switched off meanwhile: it is damage like any other
    const life = attack.dmg - attack.cmd - f.block + (state.settings.cmdAffectsLife || !counts ? cmd : 0);
    return { life, cmd: counts ? cmd : 0 };
  },
  // True when a failed answer only means the attack is already gone (answered or withdrawn elsewhere):
  // `state` is the latest state, `id` the attack the request was about.
  attackGone(state, r, id) {
    return !!(r && r.error === 'err.notPossible') && !(state.attacks || []).some((a) => a.id === id);
  },
};
if (typeof module !== 'undefined') module.exports = Rules;
